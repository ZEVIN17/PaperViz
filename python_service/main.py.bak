"""
PaperViz Python 翻译服务 v3 — Markdown 双语混排 + 图片提取
==========================================================
流程：
1. 接收翻译请求（paper_id + file_url）
2. 下载 PDF → PyMuPDF 结构化提取（标题/段落/图片）
3. 图片上传至 R2 → 生成公开 URL
4. 将全文一次性发送给 qwen-flash 翻译（超长论文自动分批）
5. 生成结构化双语 blocks → 存入 Supabase
"""

import os
import io
import re
import json
import base64
import time
import logging
import statistics
import tempfile
import traceback
from typing import Optional

import fitz  # PyMuPDF
import httpx
import uvicorn
from PIL import Image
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
PADDLE_OCR_API_URL = os.getenv("PADDLE_OCR_API_URL", "")
PADDLE_OCR_TOKEN = os.getenv("PADDLE_OCR_TOKEN", "")

# R2 配置
R2_PUBLIC_URL = os.getenv("R2_PUBLIC_URL", "")
R2_ACCOUNT_ID = os.getenv("R2_ACCOUNT_ID", "")
R2_ACCESS_KEY_ID = os.getenv("R2_ACCESS_KEY_ID", "")
R2_SECRET_ACCESS_KEY = os.getenv("R2_SECRET_ACCESS_KEY", "")
R2_BUCKET_NAME = os.getenv("R2_BUCKET_NAME", "paperviz")

# 翻译分批阈值：每批最多处理的英文字符数（保证输出 < 32K tokens）
MAX_CHARS_PER_BATCH = 55000

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("paperviz-translate")

# ============================================
# FastAPI 应用
# ============================================
app = FastAPI(title="PaperViz Translation Service", version="3.0.0")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

llm_client = OpenAI(api_key=LLM_API_KEY, base_url=LLM_BASE_URL)


# ============================================
# R2 / S3 工具函数
# ============================================
def _get_s3_client():
    """获取或创建 S3 客户端（延迟初始化）"""
    import boto3
    from botocore.config import Config as BotoConfig
    return boto3.client(
        "s3",
        endpoint_url=f"https://{R2_ACCOUNT_ID}.r2.cloudflarestorage.com",
        aws_access_key_id=R2_ACCESS_KEY_ID,
        aws_secret_access_key=R2_SECRET_ACCESS_KEY,
        region_name="auto",
        config=BotoConfig(signature_version="s3v4"),
    )


def download_from_r2_s3(file_key: str) -> bytes:
    """通过 S3 SDK 直接从 R2 bucket 下载文件"""
    s3 = _get_s3_client()
    response = s3.get_object(Bucket=R2_BUCKET_NAME, Key=file_key)
    return response["Body"].read()


def upload_to_r2(data: bytes, key: str, content_type: str = "image/png") -> str:
    """上传文件到 R2，返回公共 URL"""
    s3 = _get_s3_client()
    s3.put_object(Bucket=R2_BUCKET_NAME, Key=key, Body=data, ContentType=content_type)
    return f"{R2_PUBLIC_URL.rstrip('/')}/{key}"


# ============================================
# Supabase 工具函数
# ============================================
def supabase_headers():
    return {
        "apikey": SUPABASE_KEY,
        "Authorization": f"Bearer {SUPABASE_KEY}",
        "Content-Type": "application/json",
        "Prefer": "return=representation",
    }


async def supabase_upsert_translation(paper_id: str, data: dict):
    """插入或更新 paper_translations 表"""
    async with httpx.AsyncClient(timeout=30) as client:
        check = await client.get(
            f"{SUPABASE_URL}/rest/v1/paper_translations?paper_id=eq.{paper_id}&select=id",
            headers=supabase_headers(),
        )
        if check.status_code == 401:
            raise Exception("Supabase 认证失败，请检查 SUPABASE_SERVICE_ROLE_KEY")
        existing = check.json() if check.status_code == 200 else []

        if existing and len(existing) > 0:
            resp = await client.patch(
                f"{SUPABASE_URL}/rest/v1/paper_translations?paper_id=eq.{paper_id}",
                headers=supabase_headers(),
                json=data,
            )
        else:
            resp = await client.post(
                f"{SUPABASE_URL}/rest/v1/paper_translations",
                headers=supabase_headers(),
                json={"paper_id": paper_id, **data},
            )
        if resp.status_code >= 400:
            logger.error(f"Supabase 操作失败: {resp.status_code} {resp.text}")
            raise Exception(f"Supabase 操作失败: HTTP {resp.status_code} - {resp.text}")


# ============================================
# PDF 结构化提取 (v3)
# ============================================
def extract_structured_content(pdf_bytes: bytes, paper_id: str) -> list[dict]:
    """
    使用 PyMuPDF 提取结构化内容：标题 / 段落 / 图片。
    返回按阅读顺序排列的 blocks 列表。
    """
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")

    # ── Step 1: 统计正文字号（众数）────────────────────────
    font_sizes: list[float] = []
    for page in doc:
        text_dict = page.get_text("dict", flags=fitz.TEXT_PRESERVE_WHITESPACE)
        for block in text_dict.get("blocks", []):
            if block.get("type") != 0:
                continue
            for line in block.get("lines", []):
                for span in line.get("spans", []):
                    size = round(span["size"], 1)
                    text = span["text"].strip()
                    if len(text) > 5:
                        font_sizes.append(size)

    if not font_sizes:
        doc.close()
        return []

    body_font_size = statistics.mode(font_sizes)
    logger.info(f"[{paper_id}] 正文字号: {body_font_size}pt")

    # ── Step 2: 逐页提取 ────────────────────────────────
    all_blocks: list[dict] = []
    figure_counter = 0

    for page_num in range(len(doc)):
        page = doc[page_num]
        page_blocks: list[dict] = []

        # ─ 2a: 文本块 ─
        text_dict = page.get_text("dict", flags=fitz.TEXT_PRESERVE_WHITESPACE)
        for block in text_dict.get("blocks", []):
            if block.get("type") != 0:
                continue
            bbox = block["bbox"]
            y_pos = bbox[1]

            # 合并 block 内所有 span 的文本和格式
            spans_text = []
            max_font_size = 0.0
            is_bold = False
            for line in block.get("lines", []):
                line_text = ""
                for span in line.get("spans", []):
                    line_text += span["text"]
                    fs = span["size"]
                    if fs > max_font_size:
                        max_font_size = fs
                    if "Bold" in span.get("font", "") or "Heavy" in span.get("font", ""):
                        is_bold = True
                spans_text.append(line_text)

            full_text = "\n".join(spans_text).strip()
            full_text = re.sub(r"\s+", " ", full_text.replace("\n", " ")).strip()

            if not full_text or len(full_text) < 3:
                continue

            # 过滤页眉页脚（短字符串 + 纯数字/符号）
            if len(full_text) < 25 and re.match(r"^[\d\s\-\.\|\/\,\:]+$", full_text):
                continue

            # ── 标题判定 ──
            is_title = False
            title_level = 3
            font_diff = max_font_size - body_font_size

            if font_diff >= 1.5 and len(full_text) < 120:
                is_title = True
                if font_diff >= 6:
                    title_level = 1
                elif font_diff >= 3:
                    title_level = 2
                else:
                    title_level = 3
            elif is_bold and len(full_text) < 80 and font_diff >= 0.5:
                is_title = True
                title_level = 3

            # 关键词辅助标题检测
            lower = full_text.lower()
            if re.match(
                r"^(abstract|introduction|conclusion|references|acknowledgements?"
                r"|related\s+work|methodology|experiments?|results?"
                r"|discussion|appendix|background|overview|summary)",
                lower,
            ):
                if not is_title and len(full_text) < 80:
                    is_title = True
                if is_title and title_level > 2:
                    title_level = 2

            if is_title:
                page_blocks.append({
                    "type": "heading",
                    "level": title_level,
                    "content": full_text,
                    "page": page_num + 1,
                    "y": y_pos,
                })
            else:
                page_blocks.append({
                    "type": "paragraph",
                    "content": full_text,
                    "page": page_num + 1,
                    "y": y_pos,
                })

        # ─ 2b: 图片块 ─
        try:
            img_list = page.get_images(full=True)
            for img_idx, img_info in enumerate(img_list):
                xref = img_info[0]
                try:
                    rects = page.get_image_rects(img_info)
                    if not rects:
                        continue
                    rect = rects[0]
                    # 过滤太小的图片（图标、装饰）
                    if rect.width < 80 or rect.height < 60:
                        continue

                    # 提取图片字节
                    pix = fitz.Pixmap(doc, xref)
                    if pix.alpha:
                        pix = fitz.Pixmap(fitz.csRGB, pix)
                    img_bytes = pix.tobytes("png")
                    pix = None  # free memory

                    # 压缩大图（宽度限制 1200px）
                    img_bytes = _compress_image(img_bytes, max_width=1200)

                    # 上传到 R2
                    figure_counter += 1
                    r2_key = f"papers/{paper_id}/figures/fig-{page_num + 1}-{img_idx}.png"
                    try:
                        img_url = upload_to_r2(img_bytes, r2_key)
                    except Exception as upload_err:
                        logger.warning(f"[{paper_id}] 图片上传失败: {upload_err}")
                        b64 = base64.b64encode(img_bytes).decode()
                        img_url = f"data:image/png;base64,{b64}"

                    page_blocks.append({
                        "type": "figure",
                        "image_url": img_url,
                        "caption": f"Figure {figure_counter}",
                        "page": page_num + 1,
                        "y": rect.y0,
                    })
                except Exception as img_err:
                    logger.debug(f"[{paper_id}] 图片提取跳过 page={page_num + 1} xref={xref}: {img_err}")
        except Exception:
            pass

        # ─ 2c: 按 y 坐标排序本页 blocks ─
        page_blocks.sort(key=lambda b: b["y"])
        all_blocks.extend(page_blocks)

    doc.close()

    # ── Step 3: 合并跨页断行段落 ────────────────────────
    merged = _merge_paragraph_blocks(all_blocks)

    headings = sum(1 for b in merged if b["type"] == "heading")
    paragraphs = sum(1 for b in merged if b["type"] == "paragraph")
    figures = sum(1 for b in merged if b["type"] == "figure")
    logger.info(f"[{paper_id}] 结构化提取: {headings} 标题, {paragraphs} 段落, {figures} 图片")

    return merged


def _compress_image(img_bytes: bytes, max_width: int = 1200) -> bytes:
    """压缩图片，限制最大宽度"""
    try:
        img = Image.open(io.BytesIO(img_bytes))
        if img.width > max_width:
            ratio = max_width / img.width
            new_size = (max_width, int(img.height * ratio))
            img = img.resize(new_size, Image.LANCZOS)
        buf = io.BytesIO()
        img.save(buf, format="PNG", optimize=True)
        return buf.getvalue()
    except Exception:
        return img_bytes


def _merge_paragraph_blocks(blocks: list[dict]) -> list[dict]:
    """合并跨页断行的段落"""
    if not blocks:
        return []

    merged: list[dict] = []
    for block in blocks:
        if block["type"] != "paragraph":
            merged.append(block)
            continue

        text = block["content"]

        # 尝试与上一个段落合并（跨页断句）
        if merged and merged[-1]["type"] == "paragraph":
            prev = merged[-1]["content"]
            if (
                prev[-1:] in (",", ";", "-")
                or (text and text[0].islower())
                or prev.endswith("-")
            ):
                if prev.endswith("-"):
                    merged[-1]["content"] = prev[:-1] + text
                else:
                    merged[-1]["content"] = prev + " " + text
                continue

        merged.append(block)

    return merged


# ============================================
# PaddleOCR 兜底
# ============================================
async def extract_text_paddleocr(pdf_bytes: bytes) -> list[str]:
    """PaddleOCR 兜底提取"""
    if not PADDLE_OCR_API_URL or not PADDLE_OCR_TOKEN:
        return []
    try:
        b64_pdf = base64.b64encode(pdf_bytes).decode("utf-8")
        async with httpx.AsyncClient(timeout=120) as client:
            resp = await client.post(
                PADDLE_OCR_API_URL,
                headers={
                    "Authorization": f"token {PADDLE_OCR_TOKEN}",
                    "Content-Type": "application/json",
                },
                json={"pdf": b64_pdf, "use_ocr": True},
            )
            if resp.status_code == 200:
                result = resp.json()
                texts = []
                if isinstance(result, dict) and "result" in result:
                    for page_result in result["result"]:
                        if isinstance(page_result, dict) and "text" in page_result:
                            texts.append(page_result["text"])
                        elif isinstance(page_result, list):
                            for blk in page_result:
                                if isinstance(blk, dict) and "text" in blk:
                                    texts.append(blk["text"])
                return texts
    except Exception as e:
        logger.error(f"PaddleOCR 调用异常: {e}")
    return []


# ============================================
# AI 翻译 (v3) — 单次/自动分批
# ============================================
TRANSLATE_SYSTEM_PROMPT = (
    "你是学术论文翻译助手。将英文翻译为简体中文。要求：准确流畅，"
    "保留术语首次出现时英文原文（括号标注），公式变量不翻译。"
)


def translate_blocks(blocks: list[dict]) -> list[dict]:
    """
    对结构化 blocks 执行翻译。
    heading / paragraph → 发送给 LLM 翻译
    figure → 简单翻译图注
    """
    # 收集需要翻译的文本块及其索引
    translatable: list[tuple[int, dict]] = []
    for i, block in enumerate(blocks):
        if block["type"] in ("heading", "paragraph"):
            translatable.append((i, block))

    if not translatable:
        return blocks

    # 构建编号文本
    numbered_texts: list[str] = []
    for idx, (orig_i, block) in enumerate(translatable):
        numbered_texts.append(f"[{idx}] {block['content']}")

    full_text = "\n\n".join(numbered_texts)
    total_chars = len(full_text)
    logger.info(f"待翻译: {len(translatable)} 块, {total_chars} 字符")

    # 根据字符量决定是否分批
    if total_chars <= MAX_CHARS_PER_BATCH:
        translations = _call_translate_llm(numbered_texts, list(range(len(numbered_texts))))
    else:
        # 自动分批（基于输出限制 32K tokens）
        translations = {}
        batch: list[str] = []
        batch_indices: list[int] = []
        batch_chars = 0
        batch_count = 0

        for idx, text in enumerate(numbered_texts):
            char_count = len(text)
            if batch_chars + char_count > MAX_CHARS_PER_BATCH and batch:
                batch_count += 1
                logger.info(f"翻译批次 {batch_count}: {len(batch)} 块, {batch_chars} 字符")
                batch_result = _call_translate_llm(batch, batch_indices)
                translations.update(batch_result)
                batch = []
                batch_indices = []
                batch_chars = 0

            batch.append(text)
            batch_indices.append(idx)
            batch_chars += char_count

        if batch:
            batch_count += 1
            logger.info(f"翻译批次 {batch_count}: {len(batch)} 块, {batch_chars} 字符")
            batch_result = _call_translate_llm(batch, batch_indices)
            translations.update(batch_result)

        logger.info(f"共 {batch_count} 个批次翻译完成")

    # 将翻译结果写入 blocks
    for idx, (orig_i, block) in enumerate(translatable):
        zh = translations.get(idx, "")
        blocks[orig_i]["zh"] = zh

    # 处理图片图注翻译
    for block in blocks:
        if block["type"] == "figure":
            caption = block.get("caption", "")
            zh_caption = re.sub(r"^Figure\s+(\d+)", r"图 \1", caption)
            zh_caption = re.sub(r"^Table\s+(\d+)", r"表 \1", zh_caption)
            block["zh"] = zh_caption

    return blocks


def _call_translate_llm(numbered_texts: list[str], indices: list[int]) -> dict[int, str]:
    """调用 LLM 翻译编号文本，返回 {index: 中文翻译}"""
    full_text = "\n\n".join(numbered_texts)

    prompt = (
        "请翻译以下学术论文内容为中文。每段以 [N] 编号标记。\n"
        "请严格按原编号输出翻译，格式为：[N] 翻译内容\n"
        "不要合并或拆分段落，不要添加额外内容。\n\n"
        f"{full_text}"
    )

    try:
        t0 = time.time()
        response = llm_client.chat.completions.create(
            model=LLM_TRANSLATE_MODEL,
            messages=[
                {"role": "system", "content": TRANSLATE_SYSTEM_PROMPT},
                {"role": "user", "content": prompt},
            ],
            temperature=0.15,
            max_tokens=30000,
        )
        elapsed = time.time() - t0

        translated_text = response.choices[0].message.content or ""
        usage = response.usage
        if usage:
            logger.info(
                f"LLM 翻译完成 ({elapsed:.1f}s): "
                f"input={usage.prompt_tokens} output={usage.completion_tokens} tokens"
            )
        else:
            logger.info(f"LLM 翻译完成 ({elapsed:.1f}s)")

        return _parse_numbered_translations(translated_text, indices)

    except Exception as e:
        logger.error(f"LLM 翻译调用失败: {e}")
        return {idx: "[翻译失败]" for idx in indices}


def _parse_numbered_translations(text: str, expected_indices: list[int]) -> dict[int, str]:
    """解析 LLM 返回的编号翻译文本"""
    result: dict[int, str] = {}

    # 匹配 [N] 开头的段落
    pattern = r"\[(\d+)\]\s*(.*?)(?=\n\s*\[\d+\]|\Z)"
    matches = re.findall(pattern, text, re.DOTALL)

    for num_str, content in matches:
        idx = int(num_str)
        result[idx] = content.strip()

    missing = [i for i in expected_indices if i not in result]
    if missing:
        logger.warning(f"翻译结果缺失 {len(missing)} 个段落: {missing[:10]}...")

    return result


# ============================================
# Markdown 生成 (v3)
# ============================================
def generate_bilingual_markdown(blocks: list[dict]) -> str:
    """从结构化 blocks 生成双语 Markdown"""
    lines: list[str] = []

    for block in blocks:
        btype = block["type"]
        en = block.get("content", "")
        zh = block.get("zh", "")

        if btype == "heading":
            level = block.get("level", 2)
            prefix = "#" * level
            lines.append(f"{prefix} {en}")
            if zh:
                lines.append(f"> **{zh}**")
            lines.append("")

        elif btype == "paragraph":
            lines.append(en)
            lines.append("")
            if zh:
                lines.append(f"> {zh}")
                lines.append("")

        elif btype == "figure":
            url = block.get("image_url", "")
            caption = block.get("caption", "")
            zh_cap = block.get("zh", caption)
            lines.append(f"![{caption}]({url})")
            if zh_cap:
                lines.append(f"*{zh_cap}*")
            lines.append("")

    return "\n".join(lines)


# ============================================
# API 端点
# ============================================
class TranslateRequest(BaseModel):
    paper_id: str
    file_url: str


@app.get("/health")
async def health():
    return {"status": "ok", "service": "paperviz-translate", "version": "3.0.0"}


@app.post("/translate")
async def start_translation(req: TranslateRequest, background_tasks: BackgroundTasks):
    """触发论文翻译（异步后台执行）"""
    logger.info(f"收到翻译请求: paper_id={req.paper_id}")

    try:
        await supabase_upsert_translation(req.paper_id, {
            "status": "extracting",
            "error_message": None,
        })
    except Exception as e:
        logger.error(f"[{req.paper_id}] 无法创建翻译记录: {e}")
        raise HTTPException(status_code=500, detail=f"无法创建翻译记录: {e}")

    background_tasks.add_task(do_translate, req.paper_id, req.file_url)
    return {"success": True, "message": "翻译任务已启动", "paper_id": req.paper_id}


@app.get("/translate/status/{paper_id}")
async def get_translation_status(paper_id: str):
    """查询翻译状态"""
    async with httpx.AsyncClient(timeout=15) as client:
        resp = await client.get(
            f"{SUPABASE_URL}/rest/v1/paper_translations?paper_id=eq.{paper_id}&select=*",
            headers=supabase_headers(),
        )

        if resp.status_code == 400:
            return {"paper_id": paper_id, "status": "not_found"}
        if resp.status_code != 200:
            raise HTTPException(status_code=500, detail="查询翻译状态失败")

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
        }

        if record.get("status") == "completed":
            tp = record.get("translated_paragraphs")
            if tp:
                result["paragraphs"] = tp
            sp = record.get("source_paragraphs")
            if sp and isinstance(sp, dict):
                result["schema_version"] = sp.get("schema_version", "v1")
                result["figure_urls"] = sp.get("figure_urls", [])

        return result


# ============================================
# 翻译主流程 (v3)
# ============================================
async def do_translate(paper_id: str, file_url: str):
    """后台翻译任务"""
    try:
        # ── 1. 下载 PDF ──
        pdf_bytes = await _download_pdf(paper_id, file_url)
        logger.info(f"[{paper_id}] PDF 下载完成, {len(pdf_bytes)} bytes")

        # ── 2. 结构化提取 ──
        logger.info(f"[{paper_id}] 开始结构化提取...")
        blocks = extract_structured_content(pdf_bytes, paper_id)

        total_chars = sum(len(b.get("content", "")) for b in blocks if b["type"] == "paragraph")
        extracted_by = "pymupdf"

        # 质量检查：文本太少时用 PaddleOCR 兜底
        if total_chars < 500:
            logger.warning(f"[{paper_id}] PyMuPDF 提取文本过少 ({total_chars} chars), 尝试 PaddleOCR")
            ocr_texts = await extract_text_paddleocr(pdf_bytes)
            if ocr_texts and sum(len(t) for t in ocr_texts) > total_chars:
                figure_blocks = [b for b in blocks if b["type"] == "figure"]
                blocks = [
                    {"type": "paragraph", "content": t, "page": 0, "y": i}
                    for i, t in enumerate(ocr_texts)
                ]
                blocks.extend(figure_blocks)
                total_chars = sum(len(t) for t in ocr_texts)
                extracted_by = "paddleocr"
                logger.info(f"[{paper_id}] PaddleOCR 提取: {total_chars} chars")

        if not blocks:
            raise Exception("无法从 PDF 中提取有效文本")

        text_blocks = [b for b in blocks if b["type"] in ("heading", "paragraph")]
        figure_blocks = [b for b in blocks if b["type"] == "figure"]
        figure_urls = [b["image_url"] for b in figure_blocks if "image_url" in b]

        logger.info(
            f"[{paper_id}] 提取结果: {len(text_blocks)} 文本块, "
            f"{len(figure_blocks)} 图片, {total_chars} 字符"
        )

        await supabase_upsert_translation(paper_id, {
            "status": "translating",
            "total_paragraphs": len(text_blocks),
            "extracted_by": extracted_by,
        })

        # ── 3. AI 翻译 ──
        logger.info(f"[{paper_id}] 开始翻译 (model={LLM_TRANSLATE_MODEL})...")
        translated_blocks = translate_blocks(blocks)

        # ── 4. 清理 blocks 并存入数据库 ──
        clean_blocks = []
        for b in translated_blocks:
            clean = {"type": b["type"]}
            if b["type"] == "heading":
                clean["level"] = b.get("level", 2)
                clean["en"] = b.get("content", "")
                clean["zh"] = b.get("zh", "")
            elif b["type"] == "paragraph":
                clean["en"] = b.get("content", "")
                clean["zh"] = b.get("zh", "")
            elif b["type"] == "figure":
                clean["image_url"] = b.get("image_url", "")
                clean["caption"] = b.get("caption", "")
                clean["zh"] = b.get("zh", "")
            clean_blocks.append(clean)

        await supabase_upsert_translation(paper_id, {
            "status": "completed",
            "translated_paragraphs": clean_blocks,
            "translated_count": len(text_blocks),
            "model": LLM_TRANSLATE_MODEL,
            "total_paragraphs": len(text_blocks),
            "source_paragraphs": {
                "schema_version": "v3",
                "figure_urls": figure_urls,
            },
        })

        logger.info(
            f"[{paper_id}] ✅ 翻译完成！"
            f"{len(text_blocks)} 文本块, {len(figure_blocks)} 图片"
        )

    except Exception as e:
        error_msg = f"{type(e).__name__}: {str(e)}"
        logger.error(f"[{paper_id}] ❌ 翻译失败: {error_msg}")
        logger.error(traceback.format_exc())
        await supabase_upsert_translation(paper_id, {
            "status": "failed",
            "error_message": error_msg,
        })


async def _download_pdf(paper_id: str, file_url: str) -> bytes:
    """下载 PDF（多策略：公共URL → R2公共URL → S3 SDK）"""
    pdf_bytes = None

    if file_url and file_url.startswith("http"):
        logger.info(f"[{paper_id}] 下载 PDF: {file_url[:80]}...")
        async with httpx.AsyncClient(timeout=60, follow_redirects=True) as client:
            resp = await client.get(file_url)
            if resp.status_code == 200:
                pdf_bytes = resp.content
            else:
                logger.warning(f"[{paper_id}] HTTP {resp.status_code}")

    if pdf_bytes is None:
        r2_key = file_url.lstrip("/") if file_url else ""
        if R2_PUBLIC_URL and r2_key:
            public_url = R2_PUBLIC_URL.rstrip("/") + "/" + r2_key
            logger.info(f"[{paper_id}] 尝试 R2 公共 URL")
            async with httpx.AsyncClient(timeout=60, follow_redirects=True) as client:
                resp = await client.get(public_url)
                if resp.status_code == 200:
                    pdf_bytes = resp.content

        if pdf_bytes is None and R2_ACCESS_KEY_ID and r2_key:
            logger.info(f"[{paper_id}] 尝试 S3 SDK 直连")
            pdf_bytes = download_from_r2_s3(r2_key)

    if pdf_bytes is None or len(pdf_bytes) == 0:
        raise Exception("无法下载 PDF 文件")

    return pdf_bytes


# ============================================
# 保留旧的 /parse_pdf 端点
# ============================================
class ParseRequest(BaseModel):
    paper_id: str
    file_url: str


@app.post("/parse_pdf")
async def parse_pdf(req: ParseRequest, background_tasks: BackgroundTasks):
    """兼容旧 PDF 解析端点"""
    logger.info(f"收到 parse_pdf 请求: paper_id={req.paper_id}")
    background_tasks.add_task(do_parse_pdf_legacy, req.paper_id, req.file_url)
    return {"success": True, "message": "PDF 解析已启动"}


async def do_parse_pdf_legacy(paper_id: str, file_url: str):
    """旧解析逻辑"""
    try:
        pdf_bytes = await _download_pdf(paper_id, file_url)
        blocks = extract_structured_content(pdf_bytes, paper_id)
        paragraphs = [b["content"] for b in blocks if b["type"] == "paragraph"]

        if not paragraphs:
            return

        sections = []
        for i, text in enumerate(paragraphs):
            section_type = "body"
            title = None
            lower = text.lower()
            if i == 0 or "abstract" in lower[:50]:
                section_type = "abstract"
                title = "Abstract"
            elif any(kw in lower[:30] for kw in ["introduction", "1 ", "1."]):
                section_type = "introduction"
                title = "Introduction"
            elif any(kw in lower[:30] for kw in ["conclusion", "summary"]):
                section_type = "conclusion"
                title = "Conclusion"
            elif any(kw in lower[:30] for kw in ["reference", "bibliography"]):
                section_type = "references"
                title = "References"
            sections.append({
                "type": section_type,
                "title": title,
                "content": text,
                "tokenCount": len(text) // 4,
            })

        backend_url = os.getenv("BACKEND_URL", "http://localhost:3001")
        callback_secret = os.getenv("OCR_CALLBACK_SECRET", "")
        async with httpx.AsyncClient(timeout=30) as client:
            await client.post(
                f"{backend_url}/api/papers/{paper_id}/metadata",
                headers={
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {callback_secret}",
                },
                json={"sections": sections},
            )
        async with httpx.AsyncClient(timeout=15) as client:
            await client.patch(
                f"{SUPABASE_URL}/rest/v1/papers?id=eq.{paper_id}",
                headers=supabase_headers(),
                json={"status": "ready", "progress": 100},
            )
        logger.info(f"[{paper_id}] parse_pdf 完成: {len(sections)} 章节")
    except Exception as e:
        logger.error(f"[{paper_id}] parse_pdf 失败: {e}")


# ============================================
# 启动
# ============================================
if __name__ == "__main__":
    port = int(os.getenv("PORT", "8000"))
    logger.info(f"🚀 PaperViz Translation Service v3 on port {port}")
    logger.info(f"   Model: {LLM_TRANSLATE_MODEL}")
    logger.info(f"   Max chars/batch: {MAX_CHARS_PER_BATCH}")
    uvicorn.run(app, host="0.0.0.0", port=port)
