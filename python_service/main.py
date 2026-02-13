"""
PaperViz Python 翻译服务
=========================
流程：
1. 接收翻译请求（paper_id + file_url）
2. 下载 PDF → PyMuPDF 提取文本（PaddleOCR 兜底）
3. 将全文发送给 qwen-flash 模型翻译
4. 以段落对照形式存入 Supabase paper_translations 表
"""

import os
import io
import re
import json
import time
import logging
import tempfile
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
PADDLE_OCR_API_URL = os.getenv("PADDLE_OCR_API_URL", "")
PADDLE_OCR_TOKEN = os.getenv("PADDLE_OCR_TOKEN", "")

# R2 配置（用于下载 PDF）
R2_PUBLIC_URL = os.getenv("R2_PUBLIC_URL", "")

# R2 S3 配置（用于直接从 bucket 下载 PDF）
R2_ACCOUNT_ID = os.getenv("R2_ACCOUNT_ID", "")
R2_ACCESS_KEY_ID = os.getenv("R2_ACCESS_KEY_ID", "")
R2_SECRET_ACCESS_KEY = os.getenv("R2_SECRET_ACCESS_KEY", "")
R2_BUCKET_NAME = os.getenv("R2_BUCKET_NAME", "paperviz")

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("paperviz-translate")


def download_from_r2_s3(file_key: str) -> bytes:
    """通过 S3 SDK 直接从 R2 bucket 下载文件（备选方案）"""
    try:
        import boto3
        from botocore.config import Config as BotoConfig

        s3 = boto3.client(
            "s3",
            endpoint_url=f"https://{R2_ACCOUNT_ID}.r2.cloudflarestorage.com",
            aws_access_key_id=R2_ACCESS_KEY_ID,
            aws_secret_access_key=R2_SECRET_ACCESS_KEY,
            region_name="auto",
            config=BotoConfig(signature_version="s3v4"),
        )
        response = s3.get_object(Bucket=R2_BUCKET_NAME, Key=file_key)
        return response["Body"].read()
    except ImportError:
        logger.warning("boto3 未安装，无法使用 S3 备选下载")
        raise
    except Exception as e:
        logger.error(f"S3 下载失败: {e}")
        raise

# ============================================
# FastAPI 应用
# ============================================
app = FastAPI(title="PaperViz Translation Service", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# LLM 客户端
llm_client = OpenAI(api_key=LLM_API_KEY, base_url=LLM_BASE_URL)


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
        # 先查看是否存在
        check = await client.get(
            f"{SUPABASE_URL}/rest/v1/paper_translations?paper_id=eq.{paper_id}&select=id",
            headers=supabase_headers(),
        )
        if check.status_code == 401:
            raise Exception("Supabase 认证失败，请检查 SUPABASE_SERVICE_ROLE_KEY")
        existing = check.json() if check.status_code == 200 else []

        if existing and len(existing) > 0:
            # 更新
            resp = await client.patch(
                f"{SUPABASE_URL}/rest/v1/paper_translations?paper_id=eq.{paper_id}",
                headers=supabase_headers(),
                json=data,
            )
        else:
            # 插入
            resp = await client.post(
                f"{SUPABASE_URL}/rest/v1/paper_translations",
                headers=supabase_headers(),
                json={"paper_id": paper_id, **data},
            )
        if resp.status_code >= 400:
            logger.error(f"Supabase 操作失败: {resp.status_code} {resp.text}")
            raise Exception(f"Supabase 操作失败: HTTP {resp.status_code} - {resp.text}")


# ============================================
# PDF 文本提取
# ============================================
def extract_text_pymupdf(pdf_bytes: bytes) -> list[dict]:
    """
    使用 PyMuPDF 提取 PDF 段落文本。
    返回: [{page: int, text: str}, ...]
    """
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    paragraphs = []
    
    for page_num in range(len(doc)):
        page = doc[page_num]
        blocks = page.get_text("blocks")  # (x0, y0, x1, y1, text, block_no, block_type)
        
        for block in blocks:
            if block[6] == 0:  # text block (not image)
                text = block[4].strip()
                if text and len(text) > 10:  # 过滤太短的片段
                    paragraphs.append({
                        "page": page_num + 1,
                        "text": text,
                    })
    
    doc.close()
    return paragraphs


def merge_paragraphs(raw_paragraphs: list[dict]) -> list[str]:
    """
    将原始段落合并为连贯的段落。
    处理跨页断行、引用编号等。
    """
    if not raw_paragraphs:
        return []
    
    merged = []
    current = ""
    
    for p in raw_paragraphs:
        text = p["text"].replace("\n", " ").strip()
        text = re.sub(r"\s+", " ", text)
        
        # 跳过页眉/页脚（通常很短且包含数字）
        if len(text) < 20 and re.match(r"^[\d\s\-\.]+$", text):
            continue
        
        # 如果当前段落以小写字母/逗号结尾或新段落以小写开头 → 续接
        if current and (
            current[-1] in ",;-" or
            (text and text[0].islower()) or
            current[-1] == "-"
        ):
            if current.endswith("-"):
                current = current[:-1] + text
            else:
                current = current + " " + text
        else:
            if current:
                merged.append(current)
            current = text
    
    if current:
        merged.append(current)
    
    return merged


async def extract_text_paddleocr(pdf_bytes: bytes) -> list[str]:
    """
    PaddleOCR 兜底提取（当 PyMuPDF 提取结果质量不佳时）。
    调用远程 PaddleOCR Layout Parsing API。
    """
    if not PADDLE_OCR_API_URL or not PADDLE_OCR_TOKEN:
        logger.warning("PaddleOCR 未配置，跳过兜底提取")
        return []
    
    try:
        import base64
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
                            for block in page_result:
                                if isinstance(block, dict) and "text" in block:
                                    texts.append(block["text"])
                return texts
            else:
                logger.error(f"PaddleOCR 调用失败: {resp.status_code}")
                return []
    except Exception as e:
        logger.error(f"PaddleOCR 调用异常: {e}")
        return []


# ============================================
# AI 翻译
# ============================================
TRANSLATE_SYSTEM_PROMPT = """你是一位专业的学术论文翻译专家。请将以下英文学术论文内容翻译成简体中文。

翻译要求：
1. 保持学术用语的准确性和专业性
2. 语句通顺流畅，符合中文学术表达习惯
3. 保留原有的段落结构，每个段落翻译后用空行分隔
4. 保留专有名词首次出现时的英文原文（用括号标注）
5. 数学公式、变量名保持原文不翻译
6. 直接输出翻译结果，不要包含任何额外的解释说明
7. 严格按照原文段落顺序一一对应翻译，不要合并或拆分段落"""


def translate_full_text(paragraphs: list[str]) -> list[dict]:
    """
    将段落列表发送给 qwen-flash 进行全文翻译。
    返回中英对照段落列表 [{en: "...", zh: "..."}, ...]
    """
    if not paragraphs:
        return []
    
    # 将段落用分隔符连接，方便模型对齐
    separator = "\n\n---PARAGRAPH_BREAK---\n\n"
    full_text = separator.join(paragraphs)
    
    # 限制输入长度（qwen-flash 支持较大上下文）
    if len(full_text) > 60000:
        # 分批翻译
        return _translate_in_batches(paragraphs)
    
    prompt = f"""请逐段翻译以下学术论文内容。原文段落之间用 ---PARAGRAPH_BREAK--- 分隔。
请保持完全相同的段落分隔，翻译结果也用 ---PARAGRAPH_BREAK--- 分隔每个段落的翻译。

原文：
{full_text}"""

    try:
        response = llm_client.chat.completions.create(
            model=LLM_TRANSLATE_MODEL,
            messages=[
                {"role": "system", "content": TRANSLATE_SYSTEM_PROMPT},
                {"role": "user", "content": prompt},
            ],
            temperature=0.2,
            max_tokens=16000,
        )
        
        translated_text = response.choices[0].message.content or ""
        translated_parts = [p.strip() for p in translated_text.split("---PARAGRAPH_BREAK---")]
        
        # 对齐段落
        result = []
        for i, en_para in enumerate(paragraphs):
            zh_para = translated_parts[i] if i < len(translated_parts) else ""
            result.append({"en": en_para, "zh": zh_para})
        
        return result
        
    except Exception as e:
        logger.error(f"LLM 翻译调用失败: {e}")
        raise


def _translate_in_batches(paragraphs: list[str], batch_size: int = 20) -> list[dict]:
    """分批翻译长文档"""
    result = []
    
    for i in range(0, len(paragraphs), batch_size):
        batch = paragraphs[i:i + batch_size]
        separator = "\n\n---PARAGRAPH_BREAK---\n\n"
        batch_text = separator.join(batch)
        
        prompt = f"""请逐段翻译以下学术论文内容。原文段落之间用 ---PARAGRAPH_BREAK--- 分隔。
请保持完全相同的段落分隔，翻译结果也用 ---PARAGRAPH_BREAK--- 分隔每个段落的翻译。

原文：
{batch_text}"""
        
        try:
            response = llm_client.chat.completions.create(
                model=LLM_TRANSLATE_MODEL,
                messages=[
                    {"role": "system", "content": TRANSLATE_SYSTEM_PROMPT},
                    {"role": "user", "content": prompt},
                ],
                temperature=0.2,
                max_tokens=16000,
            )
            
            translated = response.choices[0].message.content or ""
            parts = [p.strip() for p in translated.split("---PARAGRAPH_BREAK---")]
            
            for j, en_para in enumerate(batch):
                zh_para = parts[j] if j < len(parts) else ""
                result.append({"en": en_para, "zh": zh_para})
                
        except Exception as e:
            logger.error(f"批次 {i//batch_size} 翻译失败: {e}")
            for en_para in batch:
                result.append({"en": en_para, "zh": "[翻译失败]"})
    
    return result


# ============================================
# API 端点
# ============================================
class TranslateRequest(BaseModel):
    paper_id: str
    file_url: str


class TranslateStatusResponse(BaseModel):
    paper_id: str
    status: str
    paragraphs: Optional[list] = None
    total_paragraphs: Optional[int] = None
    error_message: Optional[str] = None


@app.get("/health")
async def health():
    return {"status": "ok", "service": "paperviz-translate", "version": "2.0.0"}


@app.post("/translate")
async def start_translation(req: TranslateRequest, background_tasks: BackgroundTasks):
    """
    触发论文翻译（异步后台执行）。
    前端调用此接口后可轮询 /translate/status/{paper_id} 查看进度。
    """
    logger.info(f"收到翻译请求: paper_id={req.paper_id}")
    
    # 立即在 DB 中创建/更新状态为 extracting
    try:
        await supabase_upsert_translation(req.paper_id, {
            "status": "extracting",
            "error_message": None,
        })
    except Exception as e:
        logger.error(f"[{req.paper_id}] 无法创建翻译记录: {e}")
        raise HTTPException(status_code=500, detail=f"无法创建翻译记录: {e}")
    
    # 在后台执行翻译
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
            # UUID 格式无效等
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
        
        # 只有 completed 状态才返回段落数据
        if record.get("status") == "completed" and record.get("translated_paragraphs"):
            result["paragraphs"] = record["translated_paragraphs"]
        
        return result


async def do_translate(paper_id: str, file_url: str):
    """后台翻译任务"""
    try:
        # 1. 下载 PDF
        pdf_bytes = None

        # 方式 A：file_url 已经是完整的 http(s) URL → 直接下载
        if file_url and file_url.startswith("http"):
            download_url = file_url
            logger.info(f"[{paper_id}] 正在下载 PDF (公共URL): {download_url}")
            async with httpx.AsyncClient(timeout=60, follow_redirects=True) as client:
                pdf_resp = await client.get(download_url)
                if pdf_resp.status_code == 200:
                    pdf_bytes = pdf_resp.content
                else:
                    logger.warning(f"[{paper_id}] 公共 URL 下载失败 (HTTP {pdf_resp.status_code})，尝试 S3 直连")

        # 方式 B：相对路径或公共URL失败 → 先拼接 R2 公共 URL 尝试，再回退 S3 SDK
        if pdf_bytes is None:
            # 提取 R2 key（去掉前导斜杠）
            r2_key = file_url.lstrip("/") if file_url else ""

            # 尝试公共 URL
            if R2_PUBLIC_URL and r2_key:
                public_url = R2_PUBLIC_URL.rstrip("/") + "/" + r2_key
                logger.info(f"[{paper_id}] 尝试公共 URL: {public_url}")
                async with httpx.AsyncClient(timeout=60, follow_redirects=True) as client:
                    pdf_resp = await client.get(public_url)
                    if pdf_resp.status_code == 200:
                        pdf_bytes = pdf_resp.content

            # 回退到 S3 SDK 直连 bucket
            if pdf_bytes is None and R2_ACCESS_KEY_ID and r2_key:
                logger.info(f"[{paper_id}] 尝试 S3 SDK 直连下载: key={r2_key}")
                try:
                    pdf_bytes = download_from_r2_s3(r2_key)
                except Exception as s3e:
                    logger.error(f"[{paper_id}] S3 下载也失败: {s3e}")

        if pdf_bytes is None or len(pdf_bytes) == 0:
            raise Exception("无法下载 PDF 文件，所有下载方式均失败")
        
        logger.info(f"[{paper_id}] PDF 下载完成, 大小: {len(pdf_bytes)} bytes")
        
        # 2. PyMuPDF 提取文本
        logger.info(f"[{paper_id}] 使用 PyMuPDF 提取文本...")
        raw_paragraphs = extract_text_pymupdf(pdf_bytes)
        paragraphs = merge_paragraphs(raw_paragraphs)
        
        # 质量检查：如果提取的文本太少，用 PaddleOCR 兜底
        total_chars = sum(len(p) for p in paragraphs)
        extracted_by = "pymupdf"
        if total_chars < 500:
            logger.warning(f"[{paper_id}] PyMuPDF 提取文本过少 ({total_chars} chars)，尝试 PaddleOCR 兜底")
            ocr_texts = await extract_text_paddleocr(pdf_bytes)
            if ocr_texts and sum(len(t) for t in ocr_texts) > total_chars:
                paragraphs = ocr_texts
                total_chars = sum(len(p) for p in paragraphs)
                extracted_by = "paddleocr"
                logger.info(f"[{paper_id}] PaddleOCR 提取成功: {total_chars} chars")
        
        if not paragraphs:
            raise Exception("无法从 PDF 中提取有效文本")
        
        logger.info(f"[{paper_id}] 提取完成: {len(paragraphs)} 段, {total_chars} 字符")
        
        # 更新状态为 translating
        await supabase_upsert_translation(paper_id, {
            "status": "translating",
            "source_paragraphs": paragraphs,
            "total_paragraphs": len(paragraphs),
            "extracted_by": extracted_by,
        })
        
        # 3. AI 翻译
        logger.info(f"[{paper_id}] 开始 AI 翻译 (model={LLM_TRANSLATE_MODEL})...")
        bilingual_paragraphs = translate_full_text(paragraphs)
        
        # 4. 存入数据库
        await supabase_upsert_translation(paper_id, {
            "status": "completed",
            "translated_paragraphs": bilingual_paragraphs,
            "translated_count": len(bilingual_paragraphs),
            "model": LLM_TRANSLATE_MODEL,
            "total_paragraphs": len(paragraphs),
        })
        
        logger.info(f"[{paper_id}] ✅ 翻译完成！共 {len(bilingual_paragraphs)} 段")
        
    except Exception as e:
        error_msg = f"{type(e).__name__}: {str(e)}"
        logger.error(f"[{paper_id}] ❌ 翻译失败: {error_msg}")
        logger.error(traceback.format_exc())
        
        await supabase_upsert_translation(paper_id, {
            "status": "failed",
            "error_message": error_msg,
        })


# ============================================
# 保留旧的 /parse_pdf 端点兼容性
# ============================================
class ParseRequest(BaseModel):
    paper_id: str
    file_url: str


@app.post("/parse_pdf")
async def parse_pdf(req: ParseRequest, background_tasks: BackgroundTasks):
    """兼容旧的 PDF 解析端点（上传流程仍可使用）"""
    logger.info(f"收到 PDF 解析请求 (legacy): paper_id={req.paper_id}")
    background_tasks.add_task(do_parse_pdf_legacy, req.paper_id, req.file_url)
    return {"success": True, "message": "PDF 解析已启动"}


async def do_parse_pdf_legacy(paper_id: str, file_url: str):
    """旧的解析逻辑 - 仅提取文本写入 paper_metadata"""
    try:
        download_url = file_url
        if file_url and not file_url.startswith("http"):
            download_url = R2_PUBLIC_URL.rstrip("/") + "/" + file_url.lstrip("/")
        async with httpx.AsyncClient(timeout=60, follow_redirects=True) as client:
            pdf_resp = await client.get(download_url)
            pdf_bytes = pdf_resp.content
        
        raw_paragraphs = extract_text_pymupdf(pdf_bytes)
        paragraphs = merge_paragraphs(raw_paragraphs)
        
        if not paragraphs:
            logger.warning(f"[{paper_id}] 无法提取文本")
            return
        
        # 构建 sections 数据
        sections = []
        for i, text in enumerate(paragraphs):
            section_type = "body"
            title = None
            
            # 简单的章节识别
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
        
        # 回调后端写入 metadata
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
        
        # 更新论文状态
        async with httpx.AsyncClient(timeout=15) as client:
            await client.patch(
                f"{SUPABASE_URL}/rest/v1/papers?id=eq.{paper_id}",
                headers=supabase_headers(),
                json={"status": "ready", "progress": 100},
            )
        
        logger.info(f"[{paper_id}] PDF 解析完成: {len(sections)} 章节")
        
    except Exception as e:
        logger.error(f"[{paper_id}] PDF 解析失败: {e}")


# ============================================
# 启动
# ============================================
if __name__ == "__main__":
    port = int(os.getenv("PORT", "8000"))
    logger.info(f"🚀 PaperViz Translation Service starting on port {port}")
    logger.info(f"   Model: {LLM_TRANSLATE_MODEL}")
    logger.info(f"   Supabase: {SUPABASE_URL[:30]}...")
    uvicorn.run(app, host="0.0.0.0", port=port)
