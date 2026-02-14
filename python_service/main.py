"""
PaperViz Python 翻译服务 v5.1 — PaddleOCR 首选 + Markdown 单轨 + 并行翻译
====================================================================
流程：
1. 接收翻译请求 (paper_id + file_url)
2. 下载 PDF
3. 解析链路: PaddleOCR Job (首选) → Marker (可选回退) → PyMuPDF (兜底)
4. 产物：markdown_content (英文 Markdown, 图片已上传 R2)
5. 翻译：按段落切片 → 并行分批翻译 → markdown_zh (中文 Markdown)
6. 写入 Supabase → status=completed, schema_version=md_v3

注意：PaddleOCR 为远程 API，对服务器无 GPU/大内存要求（2核4G 即可）
"""

import os
import io
import re
import json
import base64
import time
import logging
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

PADDLE_OCR_JOB_URL = os.getenv("PADDLE_OCR_JOB_URL", "")
PADDLE_OCR_TOKEN = os.getenv("PADDLE_OCR_TOKEN", "")
PADDLE_OCR_MODEL = os.getenv("PADDLE_OCR_MODEL", "PaddleOCR-VL")

R2_PUBLIC_URL = os.getenv("R2_PUBLIC_URL", "")
R2_ACCOUNT_ID = os.getenv("R2_ACCOUNT_ID", "")
R2_ACCESS_KEY_ID = os.getenv("R2_ACCESS_KEY_ID", "")
R2_SECRET_ACCESS_KEY = os.getenv("R2_SECRET_ACCESS_KEY", "")
R2_BUCKET_NAME = os.getenv("R2_BUCKET_NAME", "paperviz")

MAX_CHARS_PER_BATCH = 55000
MAX_TRANSLATE_CONCURRENCY = 4
PADDLE_JOB_TIMEOUT = 300

# Marker 开关（设为 true 需要 GPU 或大内存服务器）
ENABLE_MARKER = os.getenv("ENABLE_MARKER", "false").lower() in ("true", "1", "yes")

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("paperviz-translate")

# ============================================
# FastAPI 应用
# ============================================
app = FastAPI(title="PaperViz Translation Service", version="5.1.0")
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
    async with httpx.AsyncClient(timeout=30) as client:
        check = await client.get(
            f"{SUPABASE_URL}/rest/v1/paper_translations?paper_id=eq.{paper_id}&select=id",
            headers=supabase_headers(),
        )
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
            raise Exception(f"Supabase error: {resp.status_code}")


async def supabase_upsert_figures(paper_id: str, figures: list[dict]):
    if not figures:
        return
    async with httpx.AsyncClient(timeout=30) as client:
        await client.delete(
            f"{SUPABASE_URL}/rest/v1/paper_figures?paper_id=eq.{paper_id}",
            headers=supabase_headers(),
        )
        rows = [{
            "paper_id": paper_id,
            "figure_type": fig.get("figure_type", "figure"),
            "caption": fig.get("caption", ""),
            "page_number": fig.get("page_number"),
            "image_url": fig.get("image_url", ""),
            "sort_order": i,
        } for i, fig in enumerate(figures)]
        if rows:
            resp = await client.post(
                f"{SUPABASE_URL}/rest/v1/paper_figures",
                headers=supabase_headers(),
                json=rows,
            )
            if resp.status_code >= 400:
                logger.warning(f"paper_figures 写入失败: {resp.status_code}")


# ============================================
# 图片压缩
# ============================================
def _compress_image_bytes(img_bytes: bytes, max_width: int = 1200) -> bytes:
    try:
        img = Image.open(io.BytesIO(img_bytes))
        if img.width > max_width:
            ratio = max_width / img.width
            img = img.resize((max_width, int(img.height * ratio)), Image.LANCZOS)
        buf = io.BytesIO()
        img.save(buf, format="PNG", optimize=True)
        return buf.getvalue()
    except Exception:
        return img_bytes


def _pil_to_png_bytes(pil_img: Image.Image, max_width: int = 1200) -> bytes:
    """将 PIL Image 转为 PNG bytes 并压缩"""
    if pil_img.width > max_width:
        ratio = max_width / pil_img.width
        pil_img = pil_img.resize((max_width, int(pil_img.height * ratio)), Image.LANCZOS)
    if pil_img.mode == "RGBA":
        bg = Image.new("RGB", pil_img.size, (255, 255, 255))
        bg.paste(pil_img, mask=pil_img.split()[3])
        pil_img = bg
    elif pil_img.mode != "RGB":
        pil_img = pil_img.convert("RGB")
    buf = io.BytesIO()
    pil_img.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


# ============================================
# 提取方案 2: Marker (可选回退，需要 GPU/大内存)
# ============================================
_marker_converter = None


def _get_marker_converter():
    """延迟初始化 Marker（只加载一次，首次需要下载模型）"""
    global _marker_converter
    if _marker_converter is None:
        logger.info("🔄 正在加载 Marker 模型（首次加载需要下载约 1GB 模型文件）...")
        from marker.converters.pdf import PdfConverter
        from marker.config.parser import ConfigParser
        config = ConfigParser({"output_format": "markdown"})
        _marker_converter = PdfConverter(config=config.generate_config_dict())
        logger.info("✅ Marker 模型加载完成")
    return _marker_converter


def extract_via_marker(pdf_bytes: bytes, paper_id: str) -> Optional[dict]:
    """
    使用 Marker 将 PDF 转为高质量 Markdown。
    返回 {"markdown": str, "figures": [...], "figure_urls": [...]}
    """
    try:
        converter = _get_marker_converter()
        result = converter(io.BytesIO(pdf_bytes))

        markdown_text = result.markdown
        images_dict = result.images   # {name: PIL.Image}
        metadata = result.metadata

        logger.info(f"[{paper_id}] Marker: md={len(markdown_text)} chars, "
                     f"images={len(images_dict)}, pages={metadata.get('pages', '?')}")

        # 上传图片到 R2，替换 markdown 中的引用
        figure_rows = []
        figure_urls = []
        for img_name, pil_img in images_dict.items():
            try:
                img_bytes = _pil_to_png_bytes(pil_img)
                r2_key = f"papers/{paper_id}/figures/{img_name}"
                r2_url = upload_to_r2(img_bytes, r2_key, "image/png")
                markdown_text = markdown_text.replace(img_name, r2_url)
                figure_urls.append(r2_url)
                figure_rows.append({
                    "figure_type": "figure",
                    "caption": img_name,
                    "page_number": 0,
                    "image_url": r2_url,
                })
                logger.info(f"[{paper_id}] 📷 {img_name} → R2 ({len(img_bytes)} bytes)")
            except Exception as e:
                logger.warning(f"[{paper_id}] 图片上传失败 {img_name}: {e}")

        return {"markdown": markdown_text, "figures": figure_rows, "figure_urls": figure_urls}

    except Exception as e:
        logger.error(f"[{paper_id}] Marker 提取失败: {e}")
        traceback.print_exc()
        return None


# ============================================
# 提取方案 1: PaddleOCR Job (首选)
# ============================================
async def extract_via_paddle_job(pdf_bytes: bytes, paper_id: str) -> Optional[dict]:
    """PaddleOCR Job API → Markdown + 图片（首选方案，零本地 GPU 开销）"""
    if not PADDLE_OCR_JOB_URL or not PADDLE_OCR_TOKEN:
        logger.warning(f"[{paper_id}] PaddleOCR 未配置 (PADDLE_OCR_JOB_URL / PADDLE_OCR_TOKEN)")
        return None
    try:
        # 1. 提交 Job
        async with httpx.AsyncClient(timeout=60) as client:
            resp = await client.post(
                PADDLE_OCR_JOB_URL,
                headers={"Authorization": f"token {PADDLE_OCR_TOKEN}"},
                files={"file": (f"{paper_id}.pdf", pdf_bytes, "application/pdf")},
                data={"model": PADDLE_OCR_MODEL},
            )
            if resp.status_code != 200:
                logger.warning(f"[{paper_id}] Paddle 提交失败: {resp.status_code} {resp.text[:200]}")
                return None
            job_data = resp.json().get("data", {})
            job_id = job_data.get("jobId")
            if not job_id:
                logger.warning(f"[{paper_id}] Paddle 返回无 jobId: {resp.text[:200]}")
                return None
            logger.info(f"[{paper_id}] Paddle Job 已提交: {job_id}")

        # 2. 轮询等待完成
        poll_url = f"{PADDLE_OCR_JOB_URL}/{job_id}"
        start = time.time()
        result_url = ""
        while time.time() - start < PADDLE_JOB_TIMEOUT:
            await asyncio.sleep(5)
            async with httpx.AsyncClient(timeout=30) as client:
                resp = await client.get(poll_url, headers={"Authorization": f"token {PADDLE_OCR_TOKEN}"})
                if resp.status_code != 200:
                    continue
                data = resp.json().get("data", {})
                state = (data.get("state") or "").lower()
                progress = data.get("extractProgress", {})
                if progress:
                    logger.info(f"[{paper_id}] Paddle 进度: {progress.get('extractedPages', '?')}/{progress.get('totalPages', '?')} 页")
                if state in ("done", "completed"):
                    ru = data.get("resultUrl")
                    if isinstance(ru, dict):
                        result_url = ru.get("jsonUrl", "") or ru.get("markdownUrl", "")
                    elif isinstance(ru, str):
                        result_url = ru
                    break
                elif state in ("failed", "error"):
                    err_msg = data.get("errorMessage", "unknown")
                    logger.error(f"[{paper_id}] Paddle Job 失败: {err_msg}")
                    return None
        else:
            logger.error(f"[{paper_id}] Paddle Job 超时 ({PADDLE_JOB_TIMEOUT}s)")
            return None
        if not result_url:
            logger.error(f"[{paper_id}] Paddle Job 完成但无 resultUrl")
            return None

        # 3. 下载 JSONL 结果
        async with httpx.AsyncClient(timeout=60) as client:
            resp = await client.get(result_url)
            if resp.status_code != 200:
                logger.error(f"[{paper_id}] Paddle 结果下载失败: {resp.status_code}")
                return None

        # 4. 解析 JSONL → Markdown + 图片映射
        page_texts: list[str] = []
        all_images: dict[str, str] = {}  # {local_path: remote_url}
        for line in resp.text.strip().split("\n"):
            if not line.strip():
                continue
            try:
                obj = json.loads(line)
            except json.JSONDecodeError:
                continue
            # 遍历所有解析结果
            for pr in obj.get("result", {}).get("layoutParsingResults", []):
                md_obj = pr.get("markdown", {})
                if isinstance(md_obj, dict):
                    text = md_obj.get("text", "")
                    if text:
                        page_texts.append(text)
                    images = md_obj.get("images")
                    if isinstance(images, dict):
                        all_images.update(images)
                    elif isinstance(images, list):
                        for img_item in images:
                            if isinstance(img_item, dict):
                                for k, v in img_item.items():
                                    all_images[k] = v
                elif isinstance(md_obj, str) and md_obj:
                    page_texts.append(md_obj)

        if not page_texts:
            logger.warning(f"[{paper_id}] Paddle JSONL 解析为空")
            return None

        markdown = "\n\n".join(page_texts)
        logger.info(f"[{paper_id}] Paddle 原始 Markdown: {len(markdown)} chars, 图片映射: {len(all_images)} 个")

        # 5. 图片处理 → 下载远程图片 → 压缩 → 上传 R2 → 替换 Markdown 中的引用
        figure_rows: list[dict] = []
        figure_urls: list[str] = []
        for idx, (local_path, remote_url) in enumerate(all_images.items()):
            if not remote_url or not remote_url.startswith("http"):
                continue
            try:
                async with httpx.AsyncClient(timeout=30, follow_redirects=True) as client:
                    img_resp = await client.get(remote_url)
                    if img_resp.status_code != 200:
                        logger.warning(f"[{paper_id}] 图片下载失败 [{img_resp.status_code}]: {remote_url[:80]}")
                        continue
                img_bytes = _compress_image_bytes(img_resp.content)
                ext = "png"
                ct = img_resp.headers.get("content-type", "")
                if "jpeg" in ct or "jpg" in ct:
                    ext = "jpg"
                r2_key = f"papers/{paper_id}/figures/paddle-{idx}.{ext}"
                r2_url = upload_to_r2(img_bytes, r2_key, ct if ct.startswith("image/") else "image/png")

                # 多种引用格式替换
                # HTML: src="local_path" → src="r2_url"
                markdown = markdown.replace(f'src="{local_path}"', f'src="{r2_url}"')
                # Markdown: ](local_path) → ](r2_url)
                markdown = markdown.replace(f']({local_path})', f']({r2_url})')
                # 直接 URL 替换（有时 PaddleOCR 直接引用远程 URL）
                markdown = markdown.replace(remote_url, r2_url)
                # local_path 可能也出现在其他位置（如 alt 文本中带路径等）
                if local_path.startswith("imgs/") or local_path.startswith("./imgs/"):
                    # 尝试不带路径前缀的替换
                    bare_name = local_path.split("/")[-1]
                    markdown = markdown.replace(f'src="{bare_name}"', f'src="{r2_url}"')
                    markdown = markdown.replace(f']({bare_name})', f']({r2_url})')

                figure_urls.append(r2_url)
                figure_rows.append({
                    "figure_type": "figure",
                    "caption": f"Figure {idx + 1}",
                    "page_number": 0,
                    "image_url": r2_url,
                })
                logger.info(f"[{paper_id}] 📷 图片 {idx}: {local_path} → R2 ({len(img_bytes)} bytes)")
            except Exception as e:
                logger.warning(f"[{paper_id}] 图片处理失败 [{local_path}]: {e}")

        # 6. 后处理：清理残留的本地图片引用（未在映射中但仍存在的 imgs/ 路径）
        markdown = _cleanup_broken_image_refs(markdown)

        logger.info(f"[{paper_id}] ✅ Paddle 提取完成: md={len(markdown)} chars, images={len(figure_urls)}")
        return {"markdown": markdown, "figures": figure_rows, "figure_urls": figure_urls}

    except Exception as e:
        logger.error(f"[{paper_id}] Paddle 异常: {e}")
        traceback.print_exc()
        return None


def _cleanup_broken_image_refs(markdown: str) -> str:
    """清理 Markdown 中残留的本地图片引用（imgs/xxx 等未被替换的路径）"""
    # 清理 HTML img 标签中引用本地路径的
    markdown = re.sub(
        r'<img\s[^>]*src="(?:(?:\./)?imgs/[^"]+)"[^>]*/?>',
        '',
        markdown
    )
    # 清理 Markdown 图片语法中引用本地路径的
    markdown = re.sub(
        r'!\[[^\]]*\]\((?:(?:\./)?imgs/[^)]+)\)',
        '',
        markdown
    )
    return markdown


# ============================================
# 提取方案 3: PyMuPDF (最终兜底)
# ============================================
def extract_via_pymupdf(pdf_bytes: bytes, paper_id: str) -> dict:
    """PyMuPDF 提取文本 + 图片 → 拼成 Markdown"""
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    md_lines: list[str] = []
    figure_rows = []
    figure_urls = []
    fig_counter = 0

    for page_num in range(len(doc)):
        page = doc[page_num]
        text = page.get_text("text").strip()
        if text:
            md_lines.append(text)
            md_lines.append("")
        try:
            for img_idx, img_info in enumerate(page.get_images(full=True)):
                xref = img_info[0]
                rects = page.get_image_rects(img_info)
                if not rects:
                    continue
                rect = rects[0]
                if rect.width < 80 or rect.height < 60:
                    continue
                pix = fitz.Pixmap(doc, xref)
                if pix.alpha:
                    pix = fitz.Pixmap(fitz.csRGB, pix)
                img_bytes = _compress_image_bytes(pix.tobytes("png"))
                pix = None
                fig_counter += 1
                r2_key = f"papers/{paper_id}/figures/pymupdf-{page_num}-{img_idx}.png"
                try:
                    r2_url = upload_to_r2(img_bytes, r2_key)
                    md_lines.append(f"![Figure {fig_counter}]({r2_url})")
                    md_lines.append("")
                    figure_urls.append(r2_url)
                    figure_rows.append({
                        "figure_type": "figure",
                        "caption": f"Figure {fig_counter}",
                        "page_number": page_num + 1,
                        "image_url": r2_url,
                    })
                except Exception:
                    pass
        except Exception:
            pass

    doc.close()
    markdown = "\n".join(md_lines)
    logger.info(f"[{paper_id}] PyMuPDF: md={len(markdown)}, images={fig_counter}")
    return {"markdown": markdown, "figures": figure_rows, "figure_urls": figure_urls}


# ============================================
# Markdown 占位保护
# ============================================
_PH_PREFIX = "\u27e6PV_"
_PH_SUFFIX = "\u27e7"
_PROTECT_PATTERNS = [
    (r"!\[[^\]]*\]\([^)]+\)", "IMG"),
    (r"\[[^\]]*\]\([^)]+\)", "LINK"),
    (r"```[\s\S]*?```", "CODE"),
    (r"`[^`]+`", "ICODE"),
    (r"\$\$[\s\S]*?\$\$", "DMATH"),
    (r"(?<!\$)\$(?!\$)[^$\n]+\$(?!\$)", "IMATH"),
    (r"\\[a-zA-Z]+\{[^}]*\}", "TEX"),
    (r"<table[\s\S]*?</table>", "TABLE"),
    (r"<img\s[^>]+/?>", "HTMLIMG"),
    (r"<div[^>]*>.*?</div>", "DIV"),
]


def protect_markdown(text: str) -> tuple[str, list[tuple[str, str]]]:
    placeholders: list[tuple[str, str]] = []
    result = text
    for pattern, tag in _PROTECT_PATTERNS:
        for match in re.finditer(pattern, result):
            ph = f"{_PH_PREFIX}{tag}_{len(placeholders)}{_PH_SUFFIX}"
            placeholders.append((ph, match.group()))
            result = result.replace(match.group(), ph, 1)
    return result, placeholders


def restore_markdown(text: str, placeholders: list[tuple[str, str]]) -> str:
    result = text
    for ph, original in reversed(placeholders):
        result = result.replace(ph, original)
    return result


# ============================================
# Markdown 切片 (按 \n\n 自然段落)
# ============================================
def split_markdown_segments(markdown: str) -> list[dict]:
    """
    按自然段落切片，保留格式标记不翻译。
    特别处理 PaddleOCR 输出的多行 HTML 块（<table>, <div>）
    """
    # 预处理：将多行 HTML 块整体标记为 protected
    # 先提取所有 <table>...</table> 和 <div>...</div> 块
    html_block_pattern = re.compile(
        r'(<table[\s\S]*?</table>|<div[\s\S]*?</div>)',
        re.IGNORECASE
    )
    # 将多行 HTML 块替换为单行占位，避免被逐行切割
    html_blocks: list[str] = []
    def _replace_html_block(m: re.Match) -> str:
        idx = len(html_blocks)
        html_blocks.append(m.group(0))
        return f"__HTML_BLOCK_{idx}__"
    processed = html_block_pattern.sub(_replace_html_block, markdown)

    segments: list[dict] = []
    in_code = False
    code_buf: list[str] = []
    para_buf: list[str] = []

    def flush_para():
        nonlocal para_buf
        if para_buf:
            text = "\n".join(para_buf).strip()
            if text:
                segments.append({"type": "translatable", "text": text})
            para_buf = []

    for line in processed.split("\n"):
        stripped = line.strip()

        # 代码块
        if stripped.startswith("```"):
            if in_code:
                code_buf.append(line)
                segments.append({"type": "protected", "text": "\n".join(code_buf)})
                code_buf = []
                in_code = False
            else:
                flush_para()
                in_code = True
                code_buf = [line]
            continue
        if in_code:
            code_buf.append(line)
            continue

        # 空行 → 段落分隔
        if not stripped:
            flush_para()
            continue

        # HTML 块占位 → protected，还原为原始 HTML
        html_block_match = re.match(r'^__HTML_BLOCK_(\d+)__$', stripped)
        if html_block_match:
            flush_para()
            block_idx = int(html_block_match.group(1))
            segments.append({"type": "protected", "text": html_blocks[block_idx]})
            continue

        # 独立图片行 / 分隔线
        if (re.match(r"^!\[[^\]]*\]\([^)]+\)$", stripped) or
            re.match(r"^<img\s", stripped, re.I) or
            stripped == "---"):
            flush_para()
            segments.append({"type": "protected", "text": stripped})
            continue

        # 块级公式 $$...$$ 单独一行
        if stripped.startswith("$$") and stripped.endswith("$$") and len(stripped) > 4:
            flush_para()
            segments.append({"type": "protected", "text": stripped})
            continue

        para_buf.append(line)

    flush_para()
    if code_buf:
        segments.append({"type": "protected", "text": "\n".join(code_buf)})

    return segments


# ============================================
# Markdown 翻译
# ============================================
TRANSLATE_SYSTEM_PROMPT = (
    "你是学术论文翻译专家。将英文学术内容翻译为简体中文。要求：\n"
    "1. 翻译准确流畅，适合中文学术阅读习惯\n"
    "2. 术语首次出现时括号保留英文原文\n"
    "3. 保留所有 Markdown 标记（#, ##, -, *, > 等）\n"
    "4. 绝对不要翻译 LaTeX 公式（$...$ 或 $$...$$）\n"
    "5. 绝对不要修改图片链接 ![...](...)\n"
    "6. 绝对不要修改 HTML 标签 <table>, <img>, <div> 等\n"
    "7. 占位符（形如 ⟦PV_...⟧）原样保留\n"
    "8. 保持原有的段落结构和换行\n"
)


async def translate_markdown(
    markdown: str, paper_id: str, progress_callback=None,
) -> str:
    """翻译 Markdown → 中文 Markdown"""
    segments = split_markdown_segments(markdown)
    translatable = [(i, seg) for i, seg in enumerate(segments) if seg["type"] == "translatable"]

    if not translatable:
        return markdown

    items: list[tuple[int, int, str, list]] = []
    for num_idx, (seg_idx, seg) in enumerate(translatable):
        protected, placeholders = protect_markdown(seg["text"])
        items.append((seg_idx, num_idx, protected, placeholders))

    # 分批
    batches: list[list[tuple[int, int, str, list]]] = []
    current_batch: list[tuple[int, int, str, list]] = []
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

    logger.info(f"[{paper_id}] 翻译: {len(translatable)} 段, {len(batches)} 批次")

    semaphore = asyncio.Semaphore(MAX_TRANSLATE_CONCURRENCY)
    translations: dict[int, str] = {}
    done_count = 0

    async def do_batch(batch_idx: int, batch: list):
        nonlocal done_count
        async with semaphore:
            numbered_texts = [f"[{item[1]}] {item[2]}" for item in batch]
            indices = [item[1] for item in batch]
            logger.info(f"[{paper_id}] 批次 {batch_idx + 1}/{len(batches)}: {len(batch)} 段")
            raw = await _call_translate_llm(numbered_texts, indices)
            for idx, zh in raw.items():
                phs = next((item[3] for item in batch if item[1] == idx), [])
                translations[idx] = restore_markdown(zh, phs)
            done_count += len(batch)
            if progress_callback:
                await progress_callback(done_count, len(translatable))

    await asyncio.gather(*[do_batch(i, b) for i, b in enumerate(batches)])

    # 回填 → 拼装中文 Markdown
    for num_idx, (seg_idx, seg) in enumerate(translatable):
        segments[seg_idx]["zh"] = translations.get(num_idx, seg["text"])

    result_lines: list[str] = []
    for seg in segments:
        if seg["type"] == "protected":
            result_lines.append(seg["text"])
        else:
            result_lines.append(seg.get("zh", seg["text"]))
        result_lines.append("")

    return "\n".join(result_lines).strip()


async def _call_translate_llm(numbered_texts: list[str], indices: list[int]) -> dict[int, str]:
    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(None, _call_translate_llm_sync, numbered_texts, indices)


def _call_translate_llm_sync(numbered_texts: list[str], indices: list[int]) -> dict[int, str]:
    full_text = "\n\n".join(numbered_texts)
    prompt = (
        "请翻译以下学术论文内容为中文。每段以 [N] 编号标记。\n"
        "请严格按原编号输出翻译，格式为：[N] 翻译内容\n"
        "不要合并或拆分段落。保留所有 Markdown 格式标记。\n"
        "占位符（形如 ⟦PV_...⟧）请原样保留。\n\n"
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
                retry_texts = []
                for t in numbered_texts:
                    m = re.match(r"\[(\d+)\]", t)
                    if m and int(m.group(1)) in missing:
                        retry_texts.append(t)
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
# API 端点
# ============================================
class TranslateRequest(BaseModel):
    paper_id: str
    file_url: str


@app.get("/health")
async def health():
    return {
        "status": "ok",
        "service": "paperviz-translate",
        "version": "5.1.0",
        "extraction_priority": "PaddleOCR → Marker → PyMuPDF" if ENABLE_MARKER else "PaddleOCR → PyMuPDF",
        "marker_enabled": ENABLE_MARKER,
    }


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
            result["markdown_content"] = record.get("markdown_content") or ""
            result["markdown_zh"] = record.get("markdown_zh") or ""
            result["figure_urls"] = record.get("figure_urls") or []
            result["paragraphs"] = []  # 兼容前端
        return result


# ============================================
# 翻译主流程 v5
# ============================================
async def do_translate(paper_id: str, file_url: str):
    try:
        # 1. 下载 PDF
        pdf_bytes = await _download_pdf(paper_id, file_url)
        logger.info(f"[{paper_id}] PDF: {len(pdf_bytes)} bytes")

        # 2. 提取 — PaddleOCR (首选) → Marker (可选) → PyMuPDF (兜底)
        markdown = ""
        figure_rows: list[dict] = []
        figure_urls: list[str] = []
        extracted_by = "pymupdf"

        # 2a: PaddleOCR Job API（首选 — 远程 API，无 GPU 要求）
        logger.info(f"[{paper_id}] 尝试 PaddleOCR 提取（首选）...")
        paddle_result = await extract_via_paddle_job(pdf_bytes, paper_id)
        if paddle_result and len(paddle_result.get("markdown", "")) > 200:
            extracted_by = "paddle_job"
            markdown = paddle_result["markdown"]
            figure_rows = paddle_result.get("figures", [])
            figure_urls = paddle_result.get("figure_urls", [])
            logger.info(f"[{paper_id}] ✅ PaddleOCR: md={len(markdown)}, images={len(figure_urls)}")
        elif ENABLE_MARKER:
            # 2b: Marker（可选回退 — 需要本地 GPU/大内存）
            logger.info(f"[{paper_id}] PaddleOCR 失败，尝试 Marker 回退...")
            try:
                marker_result = await asyncio.get_event_loop().run_in_executor(
                    None, extract_via_marker, pdf_bytes, paper_id
                )
            except Exception as e:
                logger.warning(f"[{paper_id}] Marker 失败: {e}")
                marker_result = None

            if marker_result and len(marker_result.get("markdown", "")) > 200:
                extracted_by = "marker"
                markdown = marker_result["markdown"]
                figure_rows = marker_result.get("figures", [])
                figure_urls = marker_result.get("figure_urls", [])
                logger.info(f"[{paper_id}] ✅ Marker: md={len(markdown)}, images={len(figure_urls)}")

        if not markdown or len(markdown) < 200:
            # 2c: PyMuPDF 兜底
            logger.info(f"[{paper_id}] 使用 PyMuPDF 兜底提取...")
            pymupdf_result = extract_via_pymupdf(pdf_bytes, paper_id)
            extracted_by = "pymupdf"
            markdown = pymupdf_result["markdown"]
            figure_rows = pymupdf_result.get("figures", [])
            figure_urls = pymupdf_result.get("figure_urls", [])

        if not markdown or len(markdown) < 100:
            raise Exception("无法从 PDF 提取有效文本")

        segments = split_markdown_segments(markdown)
        total_segments = sum(1 for s in segments if s["type"] == "translatable")
        logger.info(f"[{paper_id}] 提取完成 (source={extracted_by}): {total_segments} 段, {len(figure_urls)} 图")

        await supabase_upsert_figures(paper_id, figure_rows)

        await supabase_upsert_translation(paper_id, {
            "status": "translating",
            "total_paragraphs": total_segments,
            "translated_count": 0,
            "extracted_by": extracted_by,
            "markdown_content": markdown,
            "figure_urls": figure_urls if figure_urls else None,
        })

        # 3. 翻译
        logger.info(f"[{paper_id}] 开始翻译 (model={LLM_TRANSLATE_MODEL})...")

        async def on_progress(done: int, total: int):
            try:
                await supabase_upsert_translation(paper_id, {"translated_count": done})
            except Exception:
                pass

        markdown_zh = await translate_markdown(markdown, paper_id, progress_callback=on_progress)

        # 4. 完成
        await supabase_upsert_translation(paper_id, {
            "status": "completed",
            "translated_count": total_segments,
            "total_paragraphs": total_segments,
            "model": LLM_TRANSLATE_MODEL,
            "schema_version": "md_v3",
            "markdown_content": markdown,
            "markdown_zh": markdown_zh,
            "figure_urls": figure_urls if figure_urls else None,
            "source_paragraphs": json.dumps({
                "extracted_by": extracted_by,
                "segment_count": total_segments,
                "figure_count": len(figure_urls),
            }),
            "translated_paragraphs": None,
        })

        logger.info(f"[{paper_id}] ✅ 翻译完成！ {total_segments} 段, {len(figure_urls)} 图, source={extracted_by}")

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
    logger.info(f"🚀 PaperViz Translation Service v5.1 on port {port}")
    logger.info(f"   Model: {LLM_TRANSLATE_MODEL}")
    logger.info(f"   提取优先级: PaddleOCR (首选) → {'Marker → ' if ENABLE_MARKER else ''}PyMuPDF (兜底)")
    logger.info(f"   Marker: {'✅ 已启用' if ENABLE_MARKER else '❌ 未启用 (设置 ENABLE_MARKER=true 开启)'}")
    uvicorn.run(app, host="0.0.0.0", port=port)
