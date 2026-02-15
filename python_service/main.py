"""
PaperViz Python 翻译服务 v6.0 — 沉浸式 PDF 翻译
====================================================================
流程：
1. 接收翻译请求 (paper_id + file_url)
2. 下载 PDF
3. 使用 PyMuPDF 提取每页文本块（含坐标、字号）
4. 按段落合并并发 LLM 翻译
5. 在原始 PDF 上擦除英文文本，回填中文翻译
6. 生成沉浸式翻译 PDF → 上传 R2 → 存入 immersive_pdf_url
"""

import os
import io
import re
import json
import time
import logging
import asyncio
import traceback
from typing import Optional

import fitz  # PyMuPDF
import httpx
import uvicorn
from fastapi import FastAPI, HTTPException, BackgroundTasks
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from dotenv import load_dotenv
from openai import OpenAI

load_dotenv()

# ============================================
# 配置
# ============================================
SUPABASE_URL = os.getenv("SUPABASE_URL", "")
SUPABASE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
LLM_API_KEY = os.getenv("LLM_API_KEY") or os.getenv("DASHSCOPE_API_KEY", "")
LLM_BASE_URL = os.getenv("LLM_BASE_URL", "https://dashscope.aliyuncs.com/compatible-mode/v1")
LLM_TRANSLATE_MODEL = os.getenv("LLM_TRANSLATE_MODEL", "qwen-flash")

R2_PUBLIC_URL = os.getenv("R2_PUBLIC_URL", "")
R2_ACCOUNT_ID = os.getenv("R2_ACCOUNT_ID", "")
R2_ACCESS_KEY_ID = os.getenv("R2_ACCESS_KEY_ID", "")
R2_SECRET_ACCESS_KEY = os.getenv("R2_SECRET_ACCESS_KEY", "")
R2_BUCKET_NAME = os.getenv("R2_BUCKET_NAME", "paperviz")

MAX_CHARS_PER_BATCH = 55000
MAX_TRANSLATE_CONCURRENCY = 4

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("paperviz-translate")

# ============================================
# FastAPI 应用
# ============================================
app = FastAPI(title="PaperViz Immersive Translation Service", version="6.0.0")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

llm_client = OpenAI(api_key=LLM_API_KEY, base_url=LLM_BASE_URL)


# ============================================
# 中文字体加载
# ============================================
_CJK_FONT_PATH: Optional[str] = None


def _find_cjk_font() -> str:
    """查找可用的中文字体文件路径"""
    global _CJK_FONT_PATH
    if _CJK_FONT_PATH:
        return _CJK_FONT_PATH

    # 按优先级搜索字体 (优先使用 Serif/宋体以符合学术风格)
    candidates = [
        # macOS 系统字体
        "/System/Library/Fonts/Supplemental/Songti.ttc",
        "/System/Library/Fonts/Songti.ttc",
        "/System/Library/Fonts/STSong.ttc",
        # 项目本地字体目录
        os.path.join(os.path.dirname(__file__), "fonts", "NotoSerifRC-Regular.otf"),
        os.path.join(os.path.dirname(__file__), "fonts", "NotoSansSC-Regular.otf"),
        # macOS 其他
        "/System/Library/Fonts/STHeiti Medium.ttc",
        "/System/Library/Fonts/Hiragino Sans GB.ttc",
        "/System/Library/Fonts/PingFang.ttc",
        # Linux / Docker
        "/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
        "/usr/share/fonts/noto-cjk/NotoSansCJKsc-Regular.otf",
        "/usr/share/fonts/truetype/noto/NotoSansSC-Regular.ttf",
        "/usr/share/fonts/google-noto-cjk/NotoSansCJK-Regular.ttc",
    ]

    for path in candidates:
        if os.path.exists(path):
            _CJK_FONT_PATH = path
            logger.info(f"✅ 找到中文字体: {path}")
            return path

    # 最终兜底：尝试使用 fitz 自带的 CJK 字体支持
    logger.warning("⚠️ 未找到本地中文字体文件，将使用 PyMuPDF 内置 CJK 支持")
    _CJK_FONT_PATH = ""
    return ""


# ============================================
# R2 / S3 工具函数
# ============================================
def _get_s3_client():
    import boto3
    return boto3.client(
        "s3",
        endpoint_url=f"https://{R2_ACCOUNT_ID}.r2.cloudflarestorage.com",
        aws_access_key_id=R2_ACCESS_KEY_ID,
        aws_secret_access_key=R2_SECRET_ACCESS_KEY,
        region_name="auto",
    )


def download_from_r2_s3(file_key: str) -> bytes:
    s3 = _get_s3_client()
    return s3.get_object(Bucket=R2_BUCKET_NAME, Key=file_key)["Body"].read()


def upload_to_r2(data: bytes, key: str, content_type: str = "image/png") -> str:
    s3 = _get_s3_client()
    s3.put_object(Bucket=R2_BUCKET_NAME, Key=key, Body=data, ContentType=content_type)
    return f"{R2_PUBLIC_URL.rstrip('/')}/{key}" if R2_PUBLIC_URL else key


# ============================================
# Supabase 工具函数
# ============================================
def supabase_headers() -> dict:
    return {
        "apikey": SUPABASE_KEY,
        "Authorization": f"Bearer {SUPABASE_KEY}",
        "Content-Type": "application/json",
        "Prefer": "return=minimal",
    }


async def supabase_upsert_translation(paper_id: str, data: dict):
    """更新或插入翻译记录"""
    data["paper_id"] = paper_id
    data["updated_at"] = "now()"

    async with httpx.AsyncClient(timeout=15) as client:
        # 先尝试查询是否存在
        resp = await client.get(
            f"{SUPABASE_URL}/rest/v1/paper_translations?paper_id=eq.{paper_id}&select=id",
            headers=supabase_headers(),
        )
        exists = resp.status_code == 200 and resp.json()

        if exists:
            resp = await client.patch(
                f"{SUPABASE_URL}/rest/v1/paper_translations?paper_id=eq.{paper_id}",
                headers=supabase_headers(),
                json=data,
            )
        else:
            data.setdefault("status", "extracting")
            data.setdefault("total_paragraphs", 0)
            data.setdefault("translated_count", 0)
            resp = await client.post(
                f"{SUPABASE_URL}/rest/v1/paper_translations",
                headers=supabase_headers(),
                json=data,
            )

        if resp.status_code not in (200, 201, 204):
            logger.error(f"[{paper_id}] Supabase upsert 失败: {resp.status_code} {resp.text[:200]}")


# ============================================
# PDF 文本块提取（使用 PyMuPDF）
# ============================================
def extract_text_blocks(pdf_bytes: bytes) -> list[list[dict]]:
    """
    从 PDF 中提取每页的文本块，返回结构:
    [
        [  # 第 0 页
            {
                "bbox": (x0, y0, x1, y1),  # 文本块的边界框
                "text": "原始英文文本",
                "font_size": 12.0,        # 估算的字号
                "is_title": False,         # 是否是标题类文本
            },
            ...
        ],
        ...  # 更多页
    ]
    """
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    all_pages = []

    for page_num in range(len(doc)):
        page = doc[page_num]
        page_blocks = []

        # 使用 dict 格式提取，包含详细的字体信息
        text_dict = page.get_text("dict", flags=fitz.TEXT_PRESERVE_WHITESPACE)

        for block in text_dict.get("blocks", []):
            if block.get("type") != 0:  # 只处理文本块，跳过图片块
                continue

            # 收集 block 中所有行的文本
            lines_text = []
            font_sizes = []
            for line in block.get("lines", []):
                line_text_parts = []
                for span in line.get("spans", []):
                    text = span.get("text", "").strip()
                    if text:
                        line_text_parts.append(span["text"])
                        font_sizes.append(span.get("size", 10))
                if line_text_parts:
                    lines_text.append("".join(line_text_parts))

            full_text = "\n".join(lines_text).strip()
            if not full_text:
                continue

            # 跳过太短的文本（单个字符、数字等）
            if len(full_text) < 3:
                continue

            # 估算字号（取众数）
            avg_font_size = sum(font_sizes) / len(font_sizes) if font_sizes else 10
            max_font_size = max(font_sizes) if font_sizes else 10

            # 判断是否为标题类文本（字号较大或文本较短且为粗体）
            is_title = max_font_size >= 14 or (len(full_text) < 80 and max_font_size >= 12)

            bbox = block["bbox"]  # (x0, y0, x1, y1)

            page_blocks.append({
                "bbox": tuple(bbox),
                "text": full_text,
                "font_size": round(avg_font_size, 1),
                "is_title": is_title,
            })

        all_pages.append(page_blocks)

    doc.close()
    return all_pages


# ============================================
# LLM 翻译
# ============================================
TRANSLATE_SYSTEM_PROMPT = (
    "你是学术论文翻译专家。将英文学术内容翻译为简体中文。要求：\n"
    "1. 翻译准确流畅，适合中文学术阅读习惯\n"
    "2. 术语首次出现时括号保留英文原文\n"
    "3. 不要翻译 LaTeX 公式（$...$ 或 $$...$$）\n"
    "4. 不要翻译纯数字、纯标点、变量名\n"
    "5. 保持原有的段落结构\n"
    "6. 如果输入已经是中文则原样返回\n"
)


def _is_translatable(text: str) -> bool:
    """判断文本是否需要翻译（包含足够的英文字符）"""
    # 纯数字/标点/公式
    if re.match(r'^[\d\s\.\,\;\:\-\+\=\(\)\[\]\{\}\/\\$%#@&*]+$', text):
        return False
    # 计算英文字母占比
    alpha_count = sum(1 for c in text if c.isalpha() and ord(c) < 128)
    total_alpha = sum(1 for c in text if c.isalpha())
    if total_alpha == 0:
        return False
    # 如果英文字母占比超过 50% 则需要翻译
    return alpha_count / total_alpha > 0.5


async def translate_text_blocks(
    page_blocks: list[list[dict]],
    paper_id: str,
    progress_callback=None,
) -> dict[tuple[int, int], str]:
    """
    翻译所有页面的文本块。
    返回 {(page_idx, block_idx): "中文翻译"} 的映射。
    """
    # 1. 收集需要翻译的条目
    items: list[tuple[int, int, str]] = []  # (page_idx, block_idx, text)
    for page_idx, blocks in enumerate(page_blocks):
        for block_idx, block in enumerate(blocks):
            if _is_translatable(block["text"]):
                items.append((page_idx, block_idx, block["text"]))

    if not items:
        logger.warning(f"[{paper_id}] 没有需要翻译的文本块")
        return {}

    logger.info(f"[{paper_id}] 需要翻译 {len(items)} 个文本块")

    # 2. 分批
    batches: list[list[tuple[int, int, str]]] = []
    current_batch: list[tuple[int, int, str]] = []
    current_chars = 0
    for item in items:
        char_count = len(item[2])
        if current_chars + char_count > MAX_CHARS_PER_BATCH and current_batch:
            batches.append(current_batch)
            current_batch = []
            current_chars = 0
        current_batch.append(item)
        current_chars += char_count
    if current_batch:
        batches.append(current_batch)

    logger.info(f"[{paper_id}] 翻译分为 {len(batches)} 批次")

    # 3. 并行翻译
    semaphore = asyncio.Semaphore(MAX_TRANSLATE_CONCURRENCY)
    translations: dict[tuple[int, int], str] = {}
    done_count = 0

    async def do_batch(batch_idx: int, batch: list):
        nonlocal done_count
        async with semaphore:
            # 构造编号文本
            numbered_texts = []
            for i, (pg, bi, text) in enumerate(batch):
                # 将多行文本合并为单行以便翻译
                flat_text = text.replace("\n", " ").strip()
                numbered_texts.append(f"[{i}] {flat_text}")

            indices = list(range(len(batch)))
            logger.info(f"[{paper_id}] 批次 {batch_idx + 1}/{len(batches)}: {len(batch)} 段")

            raw = await _call_translate_llm(numbered_texts, indices)

            for i, (pg, bi, _) in enumerate(batch):
                zh = raw.get(i, "")
                if zh:
                    translations[(pg, bi)] = zh

            done_count += len(batch)
            if progress_callback:
                await progress_callback(done_count, len(items))

    await asyncio.gather(*[do_batch(i, b) for i, b in enumerate(batches)])

    logger.info(f"[{paper_id}] ✅ 翻译完成: {len(translations)}/{len(items)} 个文本块")
    return translations


async def _call_translate_llm(numbered_texts: list[str], indices: list[int]) -> dict[int, str]:
    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(None, _call_translate_llm_sync, numbered_texts, indices)


def _call_translate_llm_sync(numbered_texts: list[str], indices: list[int]) -> dict[int, str]:
    full_text = "\n\n".join(numbered_texts)
    prompt = (
        "请翻译以下学术论文内容为中文。每段以 [N] 编号标记。\n"
        "请严格按原编号输出翻译，格式为：[N] 翻译内容\n"
        "不要合并或拆分段落。\n\n"
        f"{full_text}"
    )

    for attempt in range(3):
        try:
            t0 = time.time()
            response = llm_client.chat.completions.create(
                model=LLM_TRANSLATE_MODEL,
                messages=[
                    {"role": "system", "content": TRANSLATE_SYSTEM_PROMPT},
                    {"role": "user", "content": prompt},
                ],
                temperature=0.1,
                max_tokens=30000,
                extra_body={"enable_thinking": False},
            )
            elapsed = time.time() - t0
            text = response.choices[0].message.content or ""
            usage = response.usage
            if usage:
                logger.info(f"LLM ({elapsed:.1f}s): in={usage.prompt_tokens}, out={usage.completion_tokens}")

            result = _parse_numbered_translations(text, indices)

            missing = [i for i in indices if i not in result]
            if missing and attempt < 2:
                logger.warning(f"缺失 {len(missing)} 段, 重试...")
                retry_texts = [t for t in numbered_texts if int(re.match(r"\[(\d+)\]", t).group(1)) in missing]
                if retry_texts:
                    result.update(_call_translate_llm_sync(retry_texts, missing))
            return result
        except Exception as e:
            if attempt < 2:
                logger.warning(f"LLM 失败 (attempt {attempt + 1}): {e}")
                time.sleep(2)
            else:
                logger.error(f"LLM 最终失败: {e}")
                return {idx: "[翻译失败]" for idx in indices}
    return {idx: "[翻译失败]" for idx in indices}


def _parse_numbered_translations(text: str, expected: list[int]) -> dict[int, str]:
    result: dict[int, str] = {}
    for m in re.finditer(r"\[(\d+)\]\s*(.*?)(?=\n\s*\[\d+\]|\Z)", text, re.DOTALL):
        result[int(m.group(1))] = m.group(2).strip()
    missing = [i for i in expected if i not in result]
    if missing:
        logger.warning(f"翻译缺失 {len(missing)} 段: {missing[:10]}")
    return result


# ============================================
# 沉浸式 PDF 生成
# ============================================
def generate_immersive_pdf(
    pdf_bytes: bytes,
    page_blocks: list[list[dict]],
    translations: dict[tuple[int, int], str],
    paper_id: str,
) -> bytes:
    """
    在原始 PDF 上进行文本擦除和中文回填，生成沉浸式翻译 PDF。

    步骤：
    1. 对每个有翻译的文本块，用白色/背景色矩形覆盖原文
    2. 在覆盖区域内使用中文字体插入翻译文本
    3. 字体大小根据区域和原文字号自适应
    """
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    font_path = _find_cjk_font()

    for page_idx in range(len(doc)):
        page = doc[page_idx]
        blocks = page_blocks[page_idx] if page_idx < len(page_blocks) else []

        for block_idx, block in enumerate(blocks):
            key = (page_idx, block_idx)
            if key not in translations:
                continue

            zh_text = translations[key]
            if not zh_text or zh_text == "[翻译失败]":
                continue

            bbox = block["bbox"]
            orig_font_size = block["font_size"]

            # 计算区域
            rect = fitz.Rect(bbox)

            # 1. 擦除原文
            # 策略优化：稍微内缩擦除区域，防止误伤图表/边框
            # 如果是标题(is_title)，则由于字号大，可以稍微放宽
            is_title = block.get("is_title", False)
            if is_title:
                erase_rect = fitz.Rect(rect.x0 - 1, rect.y0 - 1, rect.x1 + 1, rect.y1 + 1)
            else:
                # 普通正文，上下左右各内缩 0.5pt，避免覆盖邻近元素
                erase_rect = fitz.Rect(rect.x0 + 0.5, rect.y0 + 0.5, rect.x1 - 0.5, rect.y1 - 0.5)

            # 如果区域太小，就不内缩了
            if erase_rect.width < 5 or erase_rect.height < 5:
                erase_rect = rect

            shape = page.new_shape()
            shape.draw_rect(erase_rect)
            shape.finish(color=None, fill=(1, 1, 1))  # 白色填充
            shape.commit()

            # 2. 计算最佳字号 (Iterative Shrink-to-Fit)
            final_fontsize = _calc_best_fit_layout(
                page=page,
                text=zh_text,
                rect=rect,
                font_path=font_path,
                orig_font_size=orig_font_size,
                is_title=is_title
            )

            # 3. 插入中文文本
            try:
                # 确定字体名 (用于 PyMuPDF)
                fontname = "china-ss" if "Song" in (font_path or "") or "Serif" in (font_path or "") else "china-s"
                if font_path:
                    fontname = "custom-font"
                
                if font_path and os.path.exists(font_path):
                    page.insert_textbox(
                        rect,
                        zh_text,
                        fontsize=final_fontsize,
                        fontfile=font_path,
                        fontname=fontname,
                        color=(0, 0, 0),
                        align=fitz.TEXT_ALIGN_CENTER if is_title else fitz.TEXT_ALIGN_LEFT,
                    )
                else:
                    page.insert_textbox(
                        rect,
                        zh_text,
                        fontsize=final_fontsize,
                        fontname="china-s", # 尝试宋体(不支持则自动回退)
                        color=(0, 0, 0),
                        align=fitz.TEXT_ALIGN_CENTER if is_title else fitz.TEXT_ALIGN_LEFT,
                    )
            except Exception as e:
                logger.warning(f"[{paper_id}] 文本回填失败 p{page_idx} b{block_idx}: {e}")

    # 导出 PDF
    output = io.BytesIO()
    doc.save(output, garbage=4, deflate=True)
    doc.close()
    return output.getvalue()


def _calc_best_fit_layout(
    page,
    text: str,
    rect: fitz.Rect,
    font_path: str,
    orig_font_size: float,
    is_title: bool,
) -> float:
    """
    计算最佳字号，使文本能放入区域中。
    采用二分法或迭代递减法。
    """
    min_fontsize = 6.0 if not is_title else 9.0
    max_fontsize = orig_font_size * 1.0  # 起始字号不应超过原文字号太多
    
    # 尝试使用的字体名
    fontfile = font_path if font_path else None
    
    # 稍微使用比原始字号小一点的起始值，因为汉字通常较宽
    current_size = max_fontsize * 0.95
    
    # 快速迭代找到合适大小
    for _ in range(8):
        if current_size < min_fontsize:
            current_size = min_fontsize
            break
            
        # 使用 TextWriter 测量
        try:
            # 这是一个近似估算
            # 字符数 * (字号)^2 * 1.15 (行高) < rect.width * rect.height
            # 中文大约是正方形，考虑行间距
            area_needed = len(text) * (current_size ** 2) * 1.15
            rect_area = rect.width * rect.height
            
            # 另外检查单行宽度是否溢出（对于短文本）
            if len(text) < 20: 
                width_needed = len(text) * current_size
                if width_needed > rect.width * 0.95:
                    current_size *= 0.9
                    continue

            if area_needed <= rect_area * 0.95: 
                return current_size
            
            current_size *= 0.9
        except Exception:
            current_size *= 0.9
            
    return max(min_fontsize, current_size)



# ============================================
# API 端点
# ============================================
class TranslateRequest(BaseModel):
    paper_id: str
    file_url: str


@app.get("/health")
async def health():
    font_path = _find_cjk_font()
    return {
        "status": "ok",
        "service": "paperviz-immersive-translate",
        "version": "6.0.0",
        "mode": "immersive_pdf",
        "cjk_font": font_path or "builtin(china-s)",
    }


@app.post("/translate")
async def start_translation(req: TranslateRequest, background_tasks: BackgroundTasks):
    logger.info(f"收到翻译请求: paper_id={req.paper_id}")
    try:
        await supabase_upsert_translation(req.paper_id, {
            "status": "extracting",
            "error_message": None,
            "schema_version": "imm_v1",
        })
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
    background_tasks.add_task(do_translate, req.paper_id, req.file_url)
    return {"success": True, "message": "翻译任务已启动", "paper_id": req.paper_id}


@app.get("/translate/status/{paper_id}")
async def get_translate_status(paper_id: str):
    async with httpx.AsyncClient(timeout=15) as client:
        resp = await client.get(
            f"{SUPABASE_URL}/rest/v1/paper_translations?paper_id=eq.{paper_id}&select=*",
            headers=supabase_headers(),
        )
        if resp.status_code != 200:
            return {"paper_id": paper_id, "status": "not_found"}
        data = resp.json()
        if not data:
            return {"paper_id": paper_id, "status": "not_found"}
        record = data[0]
        result = {
            "paper_id": paper_id,
            "status": record.get("status", "pending"),
            "total_paragraphs": record.get("total_paragraphs", 0),
            "translated_count": record.get("translated_count", 0),
            "error_message": record.get("error_message"),
            "model": record.get("model"),
            "schema_version": record.get("schema_version", "v1"),
        }
        if record.get("status") == "completed":
            result["immersive_pdf_url"] = record.get("immersive_pdf_url") or ""
        return result


# ============================================
# 翻译主流程 v6 — 沉浸式 PDF
# ============================================
async def do_translate(paper_id: str, file_url: str):
    try:
        # 1. 下载 PDF
        pdf_bytes = await _download_pdf(paper_id, file_url)
        logger.info(f"[{paper_id}] PDF 下载完成: {len(pdf_bytes)} bytes")

        # 2. 提取文本块（含坐标和字号信息）
        logger.info(f"[{paper_id}] 正在提取文本块...")
        page_blocks = extract_text_blocks(pdf_bytes)
        total_blocks = sum(len(blocks) for blocks in page_blocks)
        translatable_blocks = sum(
            1 for blocks in page_blocks
            for block in blocks
            if _is_translatable(block["text"])
        )
        logger.info(f"[{paper_id}] 提取完成: {len(page_blocks)} 页, {total_blocks} 个文本块, {translatable_blocks} 个需要翻译")

        await supabase_upsert_translation(paper_id, {
            "status": "translating",
            "total_paragraphs": translatable_blocks,
            "translated_count": 0,
        })

        # 3. 翻译文本块
        logger.info(f"[{paper_id}] 开始翻译 (model={LLM_TRANSLATE_MODEL})...")

        async def on_progress(done: int, total: int):
            try:
                await supabase_upsert_translation(paper_id, {"translated_count": done})
            except Exception:
                pass

        translations = await translate_text_blocks(page_blocks, paper_id, progress_callback=on_progress)

        # 4. 生成沉浸式 PDF
        logger.info(f"[{paper_id}] 正在生成沉浸式 PDF...")
        await supabase_upsert_translation(paper_id, {"status": "generating_pdf"})

        immersive_pdf = await asyncio.get_event_loop().run_in_executor(
            None,
            generate_immersive_pdf,
            pdf_bytes,
            page_blocks,
            translations,
            paper_id,
        )
        logger.info(f"[{paper_id}] 沉浸式 PDF 生成完成: {len(immersive_pdf)} bytes")

        # 5. 上传到 R2
        r2_key = f"papers/{paper_id}/immersive_translated.pdf"
        immersive_pdf_url = upload_to_r2(immersive_pdf, r2_key, "application/pdf")
        logger.info(f"[{paper_id}] 沉浸式 PDF 已上传: {immersive_pdf_url}")

        # 6. 完成
        await supabase_upsert_translation(paper_id, {
            "status": "completed",
            "translated_count": translatable_blocks,
            "total_paragraphs": translatable_blocks,
            "model": LLM_TRANSLATE_MODEL,
            "schema_version": "imm_v1",
            "immersive_pdf_url": immersive_pdf_url,
        })

        logger.info(f"[{paper_id}] ✅ 沉浸式翻译完成！ {translatable_blocks} 个文本块, {len(page_blocks)} 页")

    except Exception as e:
        error_msg = f"{type(e).__name__}: {str(e)}"
        logger.error(f"[{paper_id}] ❌ 翻译失败: {error_msg}")
        logger.error(traceback.format_exc())
        await supabase_upsert_translation(paper_id, {
            "status": "failed",
            "error_message": error_msg,
        })


# ============================================
# PDF 下载
# ============================================
async def _download_pdf(paper_id: str, file_url: str) -> bytes:
    pdf_bytes = None
    if file_url and file_url.startswith("http"):
        async with httpx.AsyncClient(timeout=60, follow_redirects=True) as client:
            resp = await client.get(file_url)
            if resp.status_code == 200:
                pdf_bytes = resp.content
    if pdf_bytes is None:
        r2_key = file_url.lstrip("/") if file_url else ""
        if R2_PUBLIC_URL and r2_key:
            public_url = R2_PUBLIC_URL.rstrip("/") + "/" + r2_key
            async with httpx.AsyncClient(timeout=60, follow_redirects=True) as client:
                resp = await client.get(public_url)
                if resp.status_code == 200:
                    pdf_bytes = resp.content
        if pdf_bytes is None and R2_ACCESS_KEY_ID and r2_key:
            pdf_bytes = download_from_r2_s3(r2_key)
    if not pdf_bytes:
        raise Exception("无法下载 PDF")
    return pdf_bytes


# ============================================
# 兼容旧 /parse_pdf
# ============================================
class ParseRequest(BaseModel):
    paper_id: str
    file_url: str


@app.post("/parse_pdf")
async def parse_pdf(req: ParseRequest, background_tasks: BackgroundTasks):
    background_tasks.add_task(do_translate, req.paper_id, req.file_url)
    return {"success": True, "message": "PDF 解析已启动"}


# ============================================
# 启动
# ============================================
if __name__ == "__main__":
    port = int(os.getenv("PORT", "8000"))
    logger.info(f"🚀 PaperViz Immersive Translation Service v6.0 on port {port}")
    logger.info(f"   Model: {LLM_TRANSLATE_MODEL}")
    logger.info(f"   CJK Font: {_find_cjk_font() or 'builtin(china-s)'}")
    uvicorn.run(app, host="0.0.0.0", port=port)
