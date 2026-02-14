"""
PaperViz Python 翻译服务 v4 — PaddleOCR 优先 + Markdown/Blocks 双轨 + 并行翻译
=================================================================================
流程：
1. 接收翻译请求 (paper_id + file_url)
2. 下载 PDF
3. 解析链路三段回退: Paddle Job → Paddle 同步 → PyMuPDF
4. 产物：markdown_content + blocks(source_paragraphs) + figures(paper_figures)
5. 翻译：并行分批 + 占位保护 → markdown_zh + translated_paragraphs
6. 写入 Supabase → status=completed, schema_version=md_v3
"""

import os
import io
import re
import json
import base64
import time
import logging
import statistics
import asyncio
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
PADDLE_OCR_JOB_URL = os.getenv("PADDLE_OCR_JOB_URL", "")
PADDLE_OCR_TOKEN = os.getenv("PADDLE_OCR_TOKEN", "")
PADDLE_OCR_MODEL = os.getenv("PADDLE_OCR_MODEL", "PaddleOCR-VL")

R2_PUBLIC_URL = os.getenv("R2_PUBLIC_URL", "")
R2_ACCOUNT_ID = os.getenv("R2_ACCOUNT_ID", "")
R2_ACCESS_KEY_ID = os.getenv("R2_ACCESS_KEY_ID", "")
R2_SECRET_ACCESS_KEY = os.getenv("R2_SECRET_ACCESS_KEY", "")
R2_BUCKET_NAME = os.getenv("R2_BUCKET_NAME", "paperviz")

# 翻译分批阈值
MAX_CHARS_PER_BATCH = 55000
# 并行翻译并发上限
MAX_TRANSLATE_CONCURRENCY = 4
# Paddle Job 轮询超时（秒）
PADDLE_JOB_TIMEOUT = 180

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("paperviz-translate")

# ============================================
# FastAPI 应用
# ============================================
app = FastAPI(title="PaperViz Translation Service", version="4.0.0")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

llm_client = OpenAI(api_key=LLM_API_KEY, base_url=LLM_BASE_URL)


# ============================================
# R2 / S3 工具函数
# ============================================
def _get_s3_client():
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
    s3 = _get_s3_client()
    response = s3.get_object(Bucket=R2_BUCKET_NAME, Key=file_key)
    return response["Body"].read()


def upload_to_r2(data: bytes, key: str, content_type: str = "image/png") -> str:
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


async def supabase_upsert_figures(paper_id: str, figures: list[dict]):
    """批量写入 paper_figures（先删后插）"""
    if not figures:
        return
    async with httpx.AsyncClient(timeout=30) as client:
        await client.delete(
            f"{SUPABASE_URL}/rest/v1/paper_figures?paper_id=eq.{paper_id}",
            headers=supabase_headers(),
        )
        rows = []
        for i, fig in enumerate(figures):
            rows.append({
                "paper_id": paper_id,
                "figure_type": fig.get("figure_type", "figure"),
                "caption": fig.get("caption", ""),
                "page_number": fig.get("page_number"),
                "position_data": fig.get("position_data"),
                "image_url": fig.get("image_url", ""),
                "sort_order": i,
            })
        if rows:
            resp = await client.post(
                f"{SUPABASE_URL}/rest/v1/paper_figures",
                headers=supabase_headers(),
                json=rows,
            )
            if resp.status_code >= 400:
                logger.warning(f"paper_figures 写入失败: {resp.status_code} {resp.text}")


# ============================================
# 图片压缩工具
# ============================================
def _compress_image(img_bytes: bytes, max_width: int = 1200) -> bytes:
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


# ============================================
# PDF 结构化提取 — PyMuPDF (回退方案)
# ============================================
def extract_structured_content(pdf_bytes: bytes, paper_id: str) -> list[dict]:
    """PyMuPDF 结构化提取：标题/段落/图片"""
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")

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

    all_blocks: list[dict] = []
    figure_counter = 0

    for page_num in range(len(doc)):
        page = doc[page_num]
        page_blocks: list[dict] = []

        text_dict = page.get_text("dict", flags=fitz.TEXT_PRESERVE_WHITESPACE)
        for block in text_dict.get("blocks", []):
            if block.get("type") != 0:
                continue
            bbox = block["bbox"]
            y_pos = bbox[1]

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
            if len(full_text) < 25 and re.match(r"^[\d\s\-\.\|\/\,\:]+$", full_text):
                continue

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
                    "type": "heading", "level": title_level,
                    "content": full_text, "page": page_num + 1, "y": y_pos,
                })
            else:
                page_blocks.append({
                    "type": "paragraph", "content": full_text,
                    "page": page_num + 1, "y": y_pos,
                })

        try:
            img_list = page.get_images(full=True)
            for img_idx, img_info in enumerate(img_list):
                xref = img_info[0]
                try:
                    rects = page.get_image_rects(img_info)
                    if not rects:
                        continue
                    rect = rects[0]
                    if rect.width < 80 or rect.height < 60:
                        continue

                    pix = fitz.Pixmap(doc, xref)
                    if pix.alpha:
                        pix = fitz.Pixmap(fitz.csRGB, pix)
                    img_bytes = pix.tobytes("png")
                    pix = None

                    img_bytes = _compress_image(img_bytes, max_width=1200)

                    figure_counter += 1
                    r2_key = f"papers/{paper_id}/figures/fig-{page_num + 1}-{img_idx}.png"
                    try:
                        img_url = upload_to_r2(img_bytes, r2_key)
                    except Exception as upload_err:
                        logger.warning(f"[{paper_id}] 图片上传失败: {upload_err}")
                        b64 = base64.b64encode(img_bytes).decode()
                        img_url = f"data:image/png;base64,{b64}"

                    page_blocks.append({
                        "type": "figure", "image_url": img_url,
                        "caption": f"Figure {figure_counter}",
                        "page": page_num + 1, "y": rect.y0,
                        "position_data": {
                            "x0": rect.x0, "y0": rect.y0,
                            "x1": rect.x1, "y1": rect.y1,
                        },
                    })
                except Exception:
                    pass
        except Exception:
            pass

        page_blocks.sort(key=lambda b: b["y"])
        all_blocks.extend(page_blocks)

    doc.close()
    merged = _merge_paragraph_blocks(all_blocks)

    headings = sum(1 for b in merged if b["type"] == "heading")
    paragraphs = sum(1 for b in merged if b["type"] == "paragraph")
    figures = sum(1 for b in merged if b["type"] == "figure")
    logger.info(f"[{paper_id}] PyMuPDF 提取: {headings} 标题, {paragraphs} 段落, {figures} 图片")
    return merged


def _merge_paragraph_blocks(blocks: list[dict]) -> list[dict]:
    if not blocks:
        return []
    merged: list[dict] = []
    for block in blocks:
        if block["type"] != "paragraph":
            merged.append(block)
            continue
        text = block["content"]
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
# PaddleOCR Job 异步 API（首选）
# ============================================
async def extract_via_paddle_job(pdf_bytes: bytes, paper_id: str) -> Optional[dict]:
    """
    调用 PaddleOCR Job API 提取 PDF → Markdown + 图片。
    使用 multipart/form-data 上传文件。
    返回 {"markdown": str, "images": [{"local_path": ..., "url": ...}]} 或 None。
    """
    if not PADDLE_OCR_JOB_URL or not PADDLE_OCR_TOKEN:
        logger.info(f"[{paper_id}] Paddle Job API 未配置，跳过")
        return None

    try:
        # 1. 提交 Job（multipart 文件上传）
        async with httpx.AsyncClient(timeout=60) as client:
            resp = await client.post(
                PADDLE_OCR_JOB_URL,
                headers={"Authorization": f"token {PADDLE_OCR_TOKEN}"},
                files={"file": (f"{paper_id}.pdf", pdf_bytes, "application/pdf")},
                data={"model": PADDLE_OCR_MODEL},
            )
            if resp.status_code != 200:
                logger.warning(f"[{paper_id}] Paddle Job 提交失败: {resp.status_code} {resp.text[:200]}")
                return None

            job_data = resp.json()
            # 响应格式: {"code": 0, "data": {"jobId": "ocrjob-xxx"}}
            job_id = (job_data.get("data", {}).get("jobId")
                      or job_data.get("job_id")
                      or job_data.get("id"))
            if not job_id:
                logger.warning(f"[{paper_id}] Paddle Job 无 jobId: {job_data}")
                return None

            logger.info(f"[{paper_id}] Paddle Job 已提交: {job_id}")

        # 2. 轮询等待完成
        poll_url = f"{PADDLE_OCR_JOB_URL}/{job_id}"
        start_time = time.time()
        result_url: str = ""
        while time.time() - start_time < PADDLE_JOB_TIMEOUT:
            await asyncio.sleep(5)
            async with httpx.AsyncClient(timeout=30) as client:
                resp = await client.get(
                    poll_url,
                    headers={"Authorization": f"token {PADDLE_OCR_TOKEN}"},
                )
                if resp.status_code != 200:
                    continue
                poll_body = resp.json()
                # 响应格式: {"data": {"state": "done", "resultUrl": {"jsonUrl": "..."}}}
                data = poll_body.get("data", poll_body)
                state = (data.get("state", "") or data.get("status", "")).lower()

                progress = data.get("extractProgress", {})
                if progress:
                    total_p = progress.get("totalPages", "?")
                    done_p = progress.get("extractedPages", "?")
                    logger.info(f"[{paper_id}] Paddle Job 进度: {done_p}/{total_p} 页")

                if state in ("done", "completed", "finished", "success"):
                    result_url = (data.get("resultUrl", {}).get("jsonUrl", "")
                                  if isinstance(data.get("resultUrl"), dict)
                                  else data.get("resultUrl", ""))
                    logger.info(f"[{paper_id}] Paddle Job 完成")
                    break
                elif state in ("failed", "error"):
                    logger.warning(f"[{paper_id}] Paddle Job 失败: {data.get('error', '')}")
                    return None
        else:
            logger.warning(f"[{paper_id}] Paddle Job 超时 ({PADDLE_JOB_TIMEOUT}s)")
            return None

        if not result_url:
            logger.warning(f"[{paper_id}] Paddle Job 无 resultUrl")
            return None

        # 3. 下载 JSONL 结果并解析
        return await _download_and_parse_paddle_jsonl(result_url, paper_id)

    except Exception as e:
        logger.error(f"[{paper_id}] Paddle Job 异常: {e}")
        traceback.print_exc()
        return None


async def _download_and_parse_paddle_jsonl(jsonl_url: str, paper_id: str) -> Optional[dict]:
    """
    下载 PaddleOCR Job 产出的 JSONL 文件并解析。
    JSONL 格式: 每行一个 JSON，包含 result.layoutParsingResults[]，
    每个元素有 markdown: {text: str, images: {path: url}}。
    """
    try:
        async with httpx.AsyncClient(timeout=60) as client:
            resp = await client.get(jsonl_url)
            if resp.status_code != 200:
                logger.warning(f"[{paper_id}] JSONL 下载失败: {resp.status_code}")
                return None

        jsonl_text = resp.text.strip()
        if not jsonl_text:
            logger.warning(f"[{paper_id}] JSONL 内容为空")
            return None

        import json as _json
        all_page_texts: list[str] = []
        all_images: dict[str, str] = {}  # local_path → real_url

        for line in jsonl_text.split("\n"):
            line = line.strip()
            if not line:
                continue
            try:
                obj = _json.loads(line)
            except _json.JSONDecodeError:
                continue

            results = obj.get("result", {}).get("layoutParsingResults", [])
            for page_result in results:
                md_obj = page_result.get("markdown", {})
                if isinstance(md_obj, dict):
                    page_text = md_obj.get("text", "")
                    page_images = md_obj.get("images", {})
                    if isinstance(page_images, dict):
                        all_images.update(page_images)
                elif isinstance(md_obj, str):
                    page_text = md_obj
                else:
                    page_text = ""
                if page_text:
                    all_page_texts.append(page_text)

        if not all_page_texts:
            logger.warning(f"[{paper_id}] JSONL 解析后无 markdown 文本")
            return None

        # 合并所有页面 markdown
        full_markdown = "\n\n".join(all_page_texts)

        # 替换 markdown 中的本地图片路径为真实 URL
        for local_path, real_url in all_images.items():
            full_markdown = full_markdown.replace(f'src="{local_path}"', f'src="{real_url}"')
            full_markdown = full_markdown.replace(f']({local_path})', f']({real_url})')

        # 收集图片信息
        image_list = []
        for local_path, real_url in all_images.items():
            if real_url and real_url.startswith("http"):
                image_list.append({
                    "url": real_url,
                    "local_path": local_path,
                    "page": 0,
                    "type": "figure",
                })

        logger.info(f"[{paper_id}] Paddle Job 产物: markdown={len(full_markdown)} chars, "
                    f"{len(all_page_texts)} 页, {len(image_list)} 图片")
        return {"markdown": full_markdown, "images": image_list}

    except Exception as e:
        logger.error(f"[{paper_id}] JSONL 解析异常: {e}")
        traceback.print_exc()
        return None


# ============================================
# PaddleOCR 同步 API (回退 #2)
# ============================================
async def extract_via_paddle_sync(pdf_bytes: bytes, paper_id: str) -> Optional[str]:
    """PaddleOCR 同步 API（layout-parsing），使用 multipart 文件上传"""
    if not PADDLE_OCR_API_URL or not PADDLE_OCR_TOKEN:
        return None
    try:
        async with httpx.AsyncClient(timeout=180) as client:
            resp = await client.post(
                PADDLE_OCR_API_URL,
                headers={"Authorization": f"token {PADDLE_OCR_TOKEN}"},
                files={"file": (f"{paper_id}.pdf", pdf_bytes, "application/pdf")},
            )
            if resp.status_code != 200:
                logger.warning(f"[{paper_id}] Paddle 同步失败: {resp.status_code} {resp.text[:200]}")
                return None
            result = resp.json()
            # 同步 API 返回格式与 JSONL 类似:
            # {"result": {"layoutParsingResults": [{"markdown": {"text": ..., "images": ...}}]}}
            texts: list[str] = []
            all_images: dict[str, str] = {}
            layout_results = result.get("result", {}).get("layoutParsingResults", [])
            if layout_results:
                for page_result in layout_results:
                    md_obj = page_result.get("markdown", {})
                    if isinstance(md_obj, dict):
                        page_text = md_obj.get("text", "")
                        page_images = md_obj.get("images", {})
                        if isinstance(page_images, dict):
                            all_images.update(page_images)
                    elif isinstance(md_obj, str):
                        page_text = md_obj
                    else:
                        page_text = ""
                    if page_text:
                        texts.append(page_text)
            else:
                # 兼容旧格式
                raw_result = result.get("result", result)
                if isinstance(raw_result, dict) and "text" in raw_result:
                    texts.append(raw_result["text"])
                elif isinstance(raw_result, list):
                    for item in raw_result:
                        if isinstance(item, dict) and "text" in item:
                            texts.append(item["text"])

            if texts:
                md = "\n\n".join(texts)
                # 替换本地图片路径为真实 URL
                for local_path, real_url in all_images.items():
                    md = md.replace(f'src="{local_path}"', f'src="{real_url}"')
                    md = md.replace(f']({local_path})', f']({real_url})')
                logger.info(f"[{paper_id}] Paddle 同步提取: {len(md)} chars, {len(all_images)} 图片")
                return md
    except Exception as e:
        logger.error(f"[{paper_id}] Paddle 同步异常: {e}")
        traceback.print_exc()
    return None


# ============================================
# Markdown → Blocks 派生
# ============================================
def markdown_to_blocks(markdown: str) -> list[dict]:
    """从 Markdown 文本派生结构化 blocks"""
    blocks: list[dict] = []
    lines = markdown.split("\n")
    current_para: list[str] = []

    def flush_para():
        nonlocal current_para
        if current_para:
            text = " ".join(current_para).strip()
            if text:
                blocks.append({"type": "paragraph", "content": text, "page": 0, "y": len(blocks)})
            current_para = []

    for line in lines:
        stripped = line.strip()

        if not stripped:
            flush_para()
            continue

        if stripped == "---":
            flush_para()
            continue

        heading_match = re.match(r"^(#{1,6})\s+(.+)$", stripped)
        if heading_match:
            flush_para()
            level = len(heading_match.group(1))
            blocks.append({
                "type": "heading", "level": min(level, 3),
                "content": heading_match.group(2).strip(),
                "page": 0, "y": len(blocks),
            })
            continue

        img_match = re.match(r"!\[([^\]]*)\]\(([^)]+)\)", stripped)
        if img_match:
            flush_para()
            blocks.append({
                "type": "figure",
                "caption": img_match.group(1) or "",
                "image_url": img_match.group(2),
                "page": 0, "y": len(blocks),
            })
            continue

        current_para.append(stripped)

    flush_para()
    return blocks


# ============================================
# Markdown 清洗 & 占位保护
# ============================================
_PLACEHOLDER_PREFIX = "\u27e6PVIZ_"
_PLACEHOLDER_SUFFIX = "\u27e7"
_PROTECTED_PATTERNS = [
    (r"!\[[^\]]*\]\([^)]+\)", "IMG"),
    (r"\[[^\]]*\]\([^)]+\)", "LINK"),
    (r"```[\s\S]*?```", "CODE"),
    (r"`[^`]+`", "ICODE"),
    (r"\$\$[\s\S]*?\$\$", "DMATH"),
    (r"\$[^$]+\$", "IMATH"),
    (r"\\[a-zA-Z]+\{[^}]*\}", "LATEX"),
]


def protect_markdown(text: str) -> tuple[str, list[tuple[str, str]]]:
    """替换非文本内容为占位符"""
    placeholders: list[tuple[str, str]] = []
    result = text
    for pattern, tag in _PROTECTED_PATTERNS:
        for match in re.finditer(pattern, result):
            ph_id = f"{_PLACEHOLDER_PREFIX}{tag}_{len(placeholders)}{_PLACEHOLDER_SUFFIX}"
            placeholders.append((ph_id, match.group()))
            result = result.replace(match.group(), ph_id, 1)
    return result, placeholders


def restore_markdown(text: str, placeholders: list[tuple[str, str]]) -> str:
    """还原占位符"""
    result = text
    for ph_id, original in reversed(placeholders):
        result = result.replace(ph_id, original)
    return result


# ============================================
# Markdown 段落级切片 & 翻译
# ============================================
def split_markdown_for_translation(markdown: str) -> list[dict]:
    """将 markdown 切成段落用于翻译"""
    segments: list[dict] = []
    lines = markdown.split("\n")
    buf: list[str] = []

    def flush():
        nonlocal buf
        if buf:
            text = "\n".join(buf).strip()
            if text:
                segments.append({"type": "paragraph", "text": text})
            buf = []

    in_code_block = False
    code_buf: list[str] = []

    for line in lines:
        stripped = line.strip()

        if stripped.startswith("```"):
            if in_code_block:
                code_buf.append(line)
                segments.append({"type": "protected", "text": "\n".join(code_buf)})
                code_buf = []
                in_code_block = False
            else:
                flush()
                in_code_block = True
                code_buf = [line]
            continue

        if in_code_block:
            code_buf.append(line)
            continue

        if not stripped:
            flush()
            continue

        if stripped == "---":
            flush()
            segments.append({"type": "protected", "text": "---"})
            continue

        heading_match = re.match(r"^(#{1,6})\s+(.+)$", stripped)
        if heading_match:
            flush()
            segments.append({"type": "heading", "text": stripped})
            continue

        if re.match(r"^!\[[^\]]*\]\([^)]+\)$", stripped):
            flush()
            segments.append({"type": "protected", "text": stripped})
            continue

        buf.append(line)

    flush()
    if code_buf:
        segments.append({"type": "protected", "text": "\n".join(code_buf)})

    return segments


def generate_chinese_markdown(segments: list[dict]) -> str:
    """生成纯中文 Markdown"""
    lines: list[str] = []
    for seg in segments:
        if seg["type"] == "protected":
            lines.append(seg["text"])
        elif seg["type"] == "heading":
            zh = seg.get("zh", "")
            if zh:
                match = re.match(r"^(#{1,6})\s+", seg["text"])
                prefix = match.group(1) if match else "##"
                lines.append(f"{prefix} {zh}")
            else:
                lines.append(seg["text"])
        elif seg["type"] == "paragraph":
            zh = seg.get("zh", "")
            lines.append(zh if zh else seg["text"])
        lines.append("")
    return "\n".join(lines)


def assemble_bilingual_markdown(segments: list[dict]) -> str:
    """拼装双语混排 Markdown"""
    lines: list[str] = []
    for seg in segments:
        if seg["type"] == "protected":
            lines.append(seg["text"])
        elif seg["type"] == "heading":
            lines.append(seg["text"])
            zh = seg.get("zh", "")
            if zh:
                lines.append(f"> **{zh}**")
        elif seg["type"] == "paragraph":
            lines.append(seg["text"])
            zh = seg.get("zh", "")
            if zh:
                lines.append("")
                lines.append(f"> {zh}")
        lines.append("")
    return "\n".join(lines)


# ============================================
# AI 翻译 — 并行分批 + 占位保护
# ============================================
TRANSLATE_SYSTEM_PROMPT = (
    "你是学术论文翻译助手。将英文翻译为简体中文。要求：准确流畅，"
    "保留术语首次出现时英文原文（括号标注），公式变量不翻译。"
    "不要翻译占位符（形如 ⟦PVIZ_...⟧），原样保留。"
)


async def translate_blocks_parallel(
    blocks: list[dict], paper_id: str, progress_callback=None,
) -> list[dict]:
    """对 blocks 执行并行分批翻译"""
    translatable: list[tuple[int, dict]] = []
    for i, block in enumerate(blocks):
        if block["type"] in ("heading", "paragraph"):
            translatable.append((i, block))

    if not translatable:
        return blocks

    numbered_items: list[tuple[int, str, list]] = []
    for idx, (orig_i, block) in enumerate(translatable):
        content = block["content"]
        protected, placeholders = protect_markdown(content)
        numbered_items.append((idx, protected, placeholders))

    # 分批
    batches: list[list[tuple[int, str, list]]] = []
    current_batch: list[tuple[int, str, list]] = []
    current_chars = 0
    for item in numbered_items:
        char_count = len(item[1])
        if current_chars + char_count > MAX_CHARS_PER_BATCH and current_batch:
            batches.append(current_batch)
            current_batch = []
            current_chars = 0
        current_batch.append(item)
        current_chars += char_count
    if current_batch:
        batches.append(current_batch)

    logger.info(f"[{paper_id}] 翻译: {len(translatable)} 块, {len(batches)} 批次")

    semaphore = asyncio.Semaphore(MAX_TRANSLATE_CONCURRENCY)
    all_translations: dict[int, str] = {}
    completed_count = 0

    async def translate_batch(batch_idx: int, batch: list[tuple[int, str, list]]):
        nonlocal completed_count
        async with semaphore:
            numbered_texts = [f"[{item[0]}] {item[1]}" for item in batch]
            indices = [item[0] for item in batch]
            placeholders_map = {item[0]: item[2] for item in batch}

            logger.info(f"[{paper_id}] 批次 {batch_idx + 1}/{len(batches)}: {len(batch)} 块")
            raw_translations = await _call_translate_llm_async(numbered_texts, indices)

            for idx, zh_text in raw_translations.items():
                phs = placeholders_map.get(idx, [])
                all_translations[idx] = restore_markdown(zh_text, phs)

            completed_count += len(batch)
            if progress_callback:
                await progress_callback(completed_count, len(translatable))

    await asyncio.gather(*[translate_batch(i, b) for i, b in enumerate(batches)])

    for idx, (orig_i, block) in enumerate(translatable):
        blocks[orig_i]["zh"] = all_translations.get(idx, "")

    for block in blocks:
        if block["type"] == "figure":
            caption = block.get("caption", "")
            zh_caption = re.sub(r"^Figure\s+(\d+)", r"图 \1", caption)
            zh_caption = re.sub(r"^Table\s+(\d+)", r"表 \1", zh_caption)
            block["zh"] = zh_caption

    return blocks


async def translate_markdown_to_zh(
    markdown: str, paper_id: str, progress_callback=None,
) -> tuple[str, str]:
    """翻译 Markdown → (bilingual_markdown, chinese_markdown)"""
    segments = split_markdown_for_translation(markdown)
    translatable = [(i, seg) for i, seg in enumerate(segments) if seg["type"] in ("heading", "paragraph")]

    if not translatable:
        return markdown, markdown

    numbered_items: list[tuple[int, int, str, list]] = []
    for num_idx, (seg_idx, seg) in enumerate(translatable):
        protected, placeholders = protect_markdown(seg["text"])
        if seg["type"] == "heading":
            match = re.match(r"^#{1,6}\s+(.+)$", protected)
            if match:
                protected = match.group(1)
        numbered_items.append((seg_idx, num_idx, protected, placeholders))

    batches: list[list[tuple[int, int, str, list]]] = []
    current_batch: list[tuple[int, int, str, list]] = []
    current_chars = 0
    for item in numbered_items:
        char_count = len(item[2])
        if current_chars + char_count > MAX_CHARS_PER_BATCH and current_batch:
            batches.append(current_batch)
            current_batch = []
            current_chars = 0
        current_batch.append(item)
        current_chars += char_count
    if current_batch:
        batches.append(current_batch)

    semaphore = asyncio.Semaphore(MAX_TRANSLATE_CONCURRENCY)
    all_translations: dict[int, str] = {}
    completed_count = 0

    async def do_batch(batch_idx: int, batch: list[tuple[int, int, str, list]]):
        nonlocal completed_count
        async with semaphore:
            numbered_texts = [f"[{item[1]}] {item[2]}" for item in batch]
            indices = [item[1] for item in batch]
            logger.info(f"[{paper_id}] MD翻译 批次 {batch_idx + 1}/{len(batches)}: {len(batch)} 段")
            raw = await _call_translate_llm_async(numbered_texts, indices)
            for idx, zh in raw.items():
                phs = next((item[3] for item in batch if item[1] == idx), [])
                all_translations[idx] = restore_markdown(zh, phs)
            completed_count += len(batch)
            if progress_callback:
                await progress_callback(completed_count, len(translatable))

    await asyncio.gather(*[do_batch(i, b) for i, b in enumerate(batches)])

    for num_idx, (seg_idx, seg) in enumerate(translatable):
        segments[seg_idx]["zh"] = all_translations.get(num_idx, "")

    bilingual = assemble_bilingual_markdown(segments)
    chinese = generate_chinese_markdown(segments)
    return bilingual, chinese


async def _call_translate_llm_async(numbered_texts: list[str], indices: list[int]) -> dict[int, str]:
    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(None, _call_translate_llm_sync, numbered_texts, indices)


def _call_translate_llm_sync(numbered_texts: list[str], indices: list[int]) -> dict[int, str]:
    full_text = "\n\n".join(numbered_texts)

    prompt = (
        "请翻译以下学术论文内容为中文。每段以 [N] 编号标记。\n"
        "请严格按原编号输出翻译，格式为：[N] 翻译内容\n"
        "不要合并或拆分段落，不要添加额外内容或解释。\n"
        "占位符（形如 ⟦PVIZ_...⟧）请原样保留，不要翻译。\n\n"
        f"{full_text}"
    )

    max_retries = 2
    for attempt in range(max_retries + 1):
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

            translated_text = response.choices[0].message.content or ""
            usage = response.usage
            if usage:
                logger.info(
                    f"LLM 翻译完成 ({elapsed:.1f}s): "
                    f"input={usage.prompt_tokens} output={usage.completion_tokens} tokens"
                )

            result = _parse_numbered_translations(translated_text, indices)

            missing = [i for i in indices if i not in result]
            if missing and attempt < max_retries:
                logger.warning(f"翻译缺失 {len(missing)} 段, 重试 (attempt {attempt + 1})")
                retry_texts = []
                for t in numbered_texts:
                    m = re.match(r"\[(\d+)\]", t)
                    if m and int(m.group(1)) in missing:
                        retry_texts.append(t)
                if retry_texts:
                    retry_result = _call_translate_llm_sync(retry_texts, missing)
                    result.update(retry_result)

            return result

        except Exception as e:
            if attempt < max_retries:
                logger.warning(f"LLM 翻译失败 (attempt {attempt + 1}): {e}")
                time.sleep(2)
            else:
                logger.error(f"LLM 翻译最终失败: {e}")
                return {idx: "[翻译失败]" for idx in indices}

    return {idx: "[翻译失败]" for idx in indices}


def _parse_numbered_translations(text: str, expected_indices: list[int]) -> dict[int, str]:
    result: dict[int, str] = {}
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
# 图表资产处理
# ============================================
async def process_figures_to_r2(
    images: list[dict], paper_id: str, markdown: str,
) -> tuple[list[dict], str, list[str]]:
    """处理图片: 下载 → R2, 改写 markdown 引用, 生成 paper_figures 行"""
    figure_rows: list[dict] = []
    figure_urls: list[str] = []
    url_mapping: dict[str, str] = {}

    for idx, img_info in enumerate(images):
        orig_url = img_info.get("url", "")
        if not orig_url:
            continue

        page_num = img_info.get("page", 0)
        fig_type = img_info.get("type", "figure")
        bbox = img_info.get("bbox")

        r2_key = f"papers/{paper_id}/figures/paddle-{page_num}-{idx}.png"
        try:
            async with httpx.AsyncClient(timeout=30) as client:
                resp = await client.get(orig_url)
                if resp.status_code != 200:
                    logger.warning(f"[{paper_id}] 图片下载失败: {orig_url}")
                    continue
                img_bytes = _compress_image(resp.content, max_width=1200)

            r2_url = upload_to_r2(img_bytes, r2_key)
            url_mapping[orig_url] = r2_url
            figure_urls.append(r2_url)

            figure_rows.append({
                "figure_type": fig_type,
                "caption": f"Figure {idx + 1}" if fig_type == "figure" else f"Table {idx + 1}",
                "page_number": page_num,
                "position_data": {"bbox": bbox, "source": "paddle_job"},
                "image_url": r2_url,
            })
        except Exception as e:
            logger.warning(f"[{paper_id}] 图片处理失败 #{idx}: {e}")

    updated_md = markdown
    for old_url, new_url in url_mapping.items():
        updated_md = updated_md.replace(old_url, new_url)

    for match in re.finditer(r"!\[[^\]]*\]\(([^)]+)\)", updated_md):
        url = match.group(1)
        if url.startswith(R2_PUBLIC_URL) and url not in figure_urls:
            figure_urls.append(url)

    return figure_rows, updated_md, figure_urls


# ============================================
# API 端点
# ============================================
class TranslateRequest(BaseModel):
    paper_id: str
    file_url: str


@app.get("/health")
async def health():
    return {"status": "ok", "service": "paperviz-translate", "version": "4.0.0"}


@app.post("/translate")
async def start_translation(req: TranslateRequest, background_tasks: BackgroundTasks):
    logger.info(f"收到翻译请求: paper_id={req.paper_id}")
    try:
        await supabase_upsert_translation(req.paper_id, {
            "status": "extracting",
            "error_message": None,
            "schema_version": "md_v3",
        })
    except Exception as e:
        logger.error(f"[{req.paper_id}] 无法创建翻译记录: {e}")
        raise HTTPException(status_code=500, detail=f"无法创建翻译记录: {e}")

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
            tp = record.get("translated_paragraphs")
            if tp:
                result["paragraphs"] = tp
            result["figure_urls"] = record.get("figure_urls") or []
            result["markdown_content"] = record.get("markdown_content") or ""
            result["markdown_zh"] = record.get("markdown_zh") or ""

        return result


# ============================================
# 翻译主流程 v4
# ============================================
async def do_translate(paper_id: str, file_url: str):
    """后台翻译任务 — 三段回退 + 双轨产出"""
    try:
        # 1. 下载 PDF
        pdf_bytes = await _download_pdf(paper_id, file_url)
        logger.info(f"[{paper_id}] PDF 下载完成, {len(pdf_bytes)} bytes")

        # 2. 三段回退
        markdown_content: str = ""
        blocks: list[dict] = []
        figure_rows: list[dict] = []
        figure_urls: list[str] = []
        extracted_by = "pymupdf"

        # 2a: Paddle Job（multipart 上传 pdf_bytes）
        logger.info(f"[{paper_id}] 尝试 Paddle Job 解析...")
        paddle_result = await extract_via_paddle_job(pdf_bytes, paper_id)

        if paddle_result and paddle_result.get("markdown"):
            extracted_by = "paddle_job"
            raw_markdown = paddle_result["markdown"]

            paddle_images = paddle_result.get("images", [])
            if paddle_images:
                figure_rows, raw_markdown, figure_urls = await process_figures_to_r2(
                    paddle_images, paper_id, raw_markdown
                )

            markdown_content = raw_markdown
            blocks = markdown_to_blocks(markdown_content)
            logger.info(f"[{paper_id}] Paddle Job 成功: md={len(markdown_content)}, "
                        f"blocks={len(blocks)}, figures={len(figure_rows)}")
        else:
            # 2b: Paddle 同步
            logger.info(f"[{paper_id}] 尝试同步 OCR...")
            sync_md = await extract_via_paddle_sync(pdf_bytes, paper_id)

            if sync_md and len(sync_md) > 500:
                extracted_by = "paddle_sync"
                markdown_content = sync_md
                blocks = markdown_to_blocks(markdown_content)
                logger.info(f"[{paper_id}] Paddle 同步成功: md={len(markdown_content)}")
            else:
                # 2c: PyMuPDF
                logger.info(f"[{paper_id}] OCR 不可用, 使用 PyMuPDF")
                extracted_by = "pymupdf"
                blocks = extract_structured_content(pdf_bytes, paper_id)

                md_lines = []
                for b in blocks:
                    if b["type"] == "heading":
                        prefix = "#" * b.get("level", 2)
                        md_lines.append(f"{prefix} {b['content']}")
                    elif b["type"] == "paragraph":
                        md_lines.append(b["content"])
                    elif b["type"] == "figure":
                        url = b.get("image_url", "")
                        cap = b.get("caption", "")
                        md_lines.append(f"![{cap}]({url})")
                    md_lines.append("")
                markdown_content = "\n".join(md_lines)

                for b in blocks:
                    if b["type"] == "figure" and b.get("image_url", "").startswith("http"):
                        figure_urls.append(b["image_url"])
                        figure_rows.append({
                            "figure_type": "figure",
                            "caption": b.get("caption", ""),
                            "page_number": b.get("page"),
                            "position_data": b.get("position_data"),
                            "image_url": b["image_url"],
                        })

        if not blocks and not markdown_content:
            raise Exception("无法从 PDF 中提取有效文本")

        text_blocks = [b for b in blocks if b["type"] in ("heading", "paragraph")]
        total_text_blocks = len(text_blocks)

        logger.info(f"[{paper_id}] 提取完成 (source={extracted_by}): "
                     f"{total_text_blocks} 文本块, {len(figure_rows)} 图片")

        await supabase_upsert_figures(paper_id, figure_rows)

        await supabase_upsert_translation(paper_id, {
            "status": "translating",
            "total_paragraphs": total_text_blocks,
            "translated_count": 0,
            "extracted_by": extracted_by,
            "markdown_content": markdown_content,
            "figure_urls": figure_urls if figure_urls else None,
        })

        # 3. 并行翻译
        logger.info(f"[{paper_id}] 开始并行翻译 (model={LLM_TRANSLATE_MODEL})...")

        async def on_progress(done: int, total: int):
            try:
                await supabase_upsert_translation(paper_id, {"translated_count": done})
            except Exception:
                pass

        # 3a: blocks 翻译
        translated_blocks = await translate_blocks_parallel(
            blocks, paper_id, progress_callback=on_progress,
        )

        # 3b: Markdown 翻译
        bilingual_md, chinese_md = await translate_markdown_to_zh(
            markdown_content, paper_id,
        )

        # 4. 存入数据库
        clean_blocks = []
        for b in translated_blocks:
            clean: dict = {"type": b["type"]}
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
            "translated_count": total_text_blocks,
            "total_paragraphs": total_text_blocks,
            "model": LLM_TRANSLATE_MODEL,
            "schema_version": "md_v3",
            "markdown_content": bilingual_md,
            "markdown_zh": chinese_md,
            "figure_urls": figure_urls if figure_urls else None,
            "source_paragraphs": {
                "schema_version": "md_v3",
                "figure_urls": figure_urls,
                "extracted_by": extracted_by,
                "block_count": len(clean_blocks),
            },
        })

        logger.info(f"[{paper_id}] ✅ 翻译完成！ {total_text_blocks} 文本块, "
                     f"{len(figure_rows)} 图片, source={extracted_by}")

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
            async with httpx.AsyncClient(timeout=60, follow_redirects=True) as client:
                resp = await client.get(public_url)
                if resp.status_code == 200:
                    pdf_bytes = resp.content

        if pdf_bytes is None and R2_ACCESS_KEY_ID and r2_key:
            pdf_bytes = download_from_r2_s3(r2_key)

    if pdf_bytes is None or len(pdf_bytes) == 0:
        raise Exception("无法下载 PDF 文件")
    return pdf_bytes


# ============================================
# 保留旧 /parse_pdf（兼容）
# ============================================
class ParseRequest(BaseModel):
    paper_id: str
    file_url: str


@app.post("/parse_pdf")
async def parse_pdf(req: ParseRequest, background_tasks: BackgroundTasks):
    logger.info(f"收到 parse_pdf 请求: paper_id={req.paper_id}")
    background_tasks.add_task(do_parse_pdf_legacy, req.paper_id, req.file_url)
    return {"success": True, "message": "PDF 解析已启动"}


async def do_parse_pdf_legacy(paper_id: str, file_url: str):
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
                "type": section_type, "title": title,
                "content": text, "tokenCount": len(text) // 4,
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
    logger.info(f"🚀 PaperViz Translation Service v4 on port {port}")
    logger.info(f"   Model: {LLM_TRANSLATE_MODEL}")
    logger.info(f"   Max chars/batch: {MAX_CHARS_PER_BATCH}")
    logger.info(f"   Max concurrency: {MAX_TRANSLATE_CONCURRENCY}")
    logger.info(f"   Paddle Job URL: {PADDLE_OCR_JOB_URL or 'not configured'}")
    uvicorn.run(app, host="0.0.0.0", port=port)