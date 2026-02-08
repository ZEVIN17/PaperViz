"""
PaperViz PDF 解析微服务

功能：
1. 接收 PDF 文件 URL
2. 调用百度飞桨 PaddleOCR Layout Parsing API 提取文本
3. 回退方案：使用 PyMuPDF 提取文本
4. 通过 Webhook 或直接更新 Supabase

端点：
- POST /parse_pdf - 解析 PDF 并提取文本
- GET /health - 健康检查
"""

import os
import io
import base64
import logging
from typing import Optional
from contextlib import asynccontextmanager

import httpx
import fitz  # PyMuPDF
from fastapi import FastAPI, HTTPException, BackgroundTasks
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from dotenv import load_dotenv

# 加载环境变量
load_dotenv()

# 配置日志
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

# 环境变量
SUPABASE_URL = os.getenv('SUPABASE_URL')
SUPABASE_SERVICE_ROLE_KEY = os.getenv('SUPABASE_SERVICE_ROLE_KEY')
OCR_CALLBACK_SECRET = os.getenv('OCR_CALLBACK_SECRET')

# 百度飞桨 PaddleOCR Layout Parsing API 配置
PADDLE_OCR_API_URL = os.getenv('PADDLE_OCR_API_URL', 'https://ob6bi8k0a2h0legc.aistudio-app.com/layout-parsing')
PADDLE_OCR_TOKEN = os.getenv('PADDLE_OCR_TOKEN')

# HTTP 客户端
http_client: Optional[httpx.AsyncClient] = None


@asynccontextmanager
async def lifespan(app: FastAPI):
    """应用生命周期管理"""
    global http_client
    http_client = httpx.AsyncClient(timeout=120.0)  # 增加超时时间，OCR 可能较慢
    logger.info("PDF 解析服务启动")
    yield
    await http_client.aclose()
    logger.info("PDF 解析服务关闭")


# 创建 FastAPI 应用
app = FastAPI(
    title="PaperViz PDF 解析服务",
    description="PDF 文本提取微服务，支持 OCR 和直接文本提取",
    version="1.0.0",
    lifespan=lifespan
)

# CORS 配置
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# 请求模型
class ParsePDFRequest(BaseModel):
    file_url: str
    paper_id: str
    webhook_url: Optional[str] = None  # 回调 URL（可选）


# 响应模型
class ParsePDFResponse(BaseModel):
    success: bool
    message: str
    paper_id: str


class HealthResponse(BaseModel):
    status: str
    service: str
    version: str
    ocr_enabled: bool


# ============================================
# 文本提取功能
# ============================================

async def download_pdf(url: str) -> bytes:
    """从 URL 下载 PDF 文件"""
    logger.info(f"正在下载 PDF: {url}")
    response = await http_client.get(url)
    response.raise_for_status()
    logger.info(f"PDF 下载完成, 大小: {len(response.content)} bytes")
    return response.content


def extract_text_with_pymupdf(pdf_bytes: bytes) -> str:
    """使用 PyMuPDF 提取 PDF 文本（轻量级回退方案）"""
    logger.info("使用 PyMuPDF 提取文本")
    text_parts = []
    
    try:
        # 从内存打开 PDF
        doc = fitz.open(stream=pdf_bytes, filetype="pdf")
        
        for page_num, page in enumerate(doc):
            page_text = page.get_text()
            if page_text.strip():
                text_parts.append(f"--- 第 {page_num + 1} 页 ---\n{page_text}")
        
        doc.close()
        
        full_text = "\n\n".join(text_parts)
        logger.info(f"PyMuPDF 提取完成, 总字符数: {len(full_text)}")
        return full_text
        
    except Exception as e:
        logger.error(f"PyMuPDF 提取失败: {e}")
        raise


async def extract_text_with_paddle_ocr(pdf_bytes: bytes) -> str:
    """
    使用百度飞桨 PaddleOCR Layout Parsing API 提取文本
    
    API 说明：
    - 支持 PDF 和图像输入
    - 返回 Markdown 格式的解析结果
    - fileType: 0 = PDF, 1 = 图像
    """
    if not PADDLE_OCR_TOKEN:
        raise ValueError("PaddleOCR API Token 未配置 (PADDLE_OCR_TOKEN)")
    
    logger.info("使用百度飞桨 PaddleOCR Layout Parsing API 提取文本")
    
    try:
        # 将 PDF 转换为 Base64
        file_data = base64.b64encode(pdf_bytes).decode("ascii")
        
        # 构建请求头
        headers = {
            "Authorization": f"token {PADDLE_OCR_TOKEN}",
            "Content-Type": "application/json"
        }
        
        # 构建请求体
        payload = {
            "file": file_data,
            "fileType": 0,  # 0 = PDF, 1 = 图像
            "useDocOrientationClassify": False,  # 不使用文档方向分类（节省时间）
            "useDocUnwarping": False,  # 不使用文档校正
            "useChartRecognition": False,  # 不识别图表（节省时间）
        }
        
        # 调用 API
        logger.info(f"调用 PaddleOCR API: {PADDLE_OCR_API_URL}")
        response = await http_client.post(
            PADDLE_OCR_API_URL,
            json=payload,
            headers=headers
        )
        
        if response.status_code != 200:
            logger.error(f"PaddleOCR API 返回错误: {response.status_code}, {response.text}")
            raise Exception(f"PaddleOCR API 错误: {response.status_code}")
        
        result = response.json()
        
        # 检查返回结果格式
        if "result" not in result:
            logger.error(f"PaddleOCR API 返回格式异常: {result}")
            raise Exception("PaddleOCR API 返回格式异常")
        
        # 提取 Markdown 文本
        text_parts = []
        layout_results = result["result"].get("layoutParsingResults", [])
        
        for i, page_result in enumerate(layout_results):
            markdown_content = page_result.get("markdown", {}).get("text", "")
            if markdown_content.strip():
                text_parts.append(f"--- 第 {i + 1} 页 ---\n{markdown_content}")
        
        full_text = "\n\n".join(text_parts)
        logger.info(f"PaddleOCR 提取完成, 总字符数: {len(full_text)}")
        return full_text
        
    except httpx.TimeoutException:
        logger.error("PaddleOCR API 请求超时")
        raise
    except Exception as e:
        logger.error(f"PaddleOCR 提取失败: {e}")
        raise


async def extract_text(pdf_bytes: bytes) -> str:
    """
    提取 PDF 文本
    策略：
    1. 首先尝试 PyMuPDF 直接提取（大多数 PDF 有嵌入文本）
    2. 如果提取文本太少，尝试 PaddleOCR API
    3. 如果 OCR 失败，回退到 PyMuPDF 结果
    """
    # 首先尝试 PyMuPDF 直接提取（大多数 PDF 有嵌入文本）
    pymupdf_text = ""
    try:
        pymupdf_text = extract_text_with_pymupdf(pdf_bytes)
        if len(pymupdf_text.strip()) > 500:  # 如果有足够的文本
            logger.info("PyMuPDF 提取的文本足够，跳过 OCR")
            return pymupdf_text
    except Exception as e:
        logger.warning(f"PyMuPDF 直接提取失败: {e}")
    
    # 如果 PyMuPDF 提取文本太少，尝试 OCR
    if PADDLE_OCR_TOKEN:
        try:
            ocr_text = await extract_text_with_paddle_ocr(pdf_bytes)
            if ocr_text.strip():
                return ocr_text
        except Exception as e:
            logger.warning(f"PaddleOCR 失败，回退到 PyMuPDF: {e}")
    
    # 最终回退：返回 PyMuPDF 结果（即使文本较少）
    if pymupdf_text:
        return pymupdf_text
    
    # 兜底：再次尝试 PyMuPDF
    return extract_text_with_pymupdf(pdf_bytes)


# ============================================
# 回调功能
# ============================================

async def send_webhook_callback(
    webhook_url: str,
    paper_id: str,
    text: Optional[str],
    success: bool,
    error: Optional[str] = None
):
    """发送 Webhook 回调"""
    logger.info(f"发送回调到: {webhook_url}")
    
    headers = {}
    if OCR_CALLBACK_SECRET:
        headers["Authorization"] = f"Bearer {OCR_CALLBACK_SECRET}"
    
    payload = {
        "paperId": paper_id,
        "success": success,
        "text": text,
        "error": error
    }
    
    try:
        response = await http_client.post(
            webhook_url,
            json=payload,
            headers=headers
        )
        response.raise_for_status()
        logger.info(f"回调成功: {response.status_code}")
    except Exception as e:
        logger.error(f"回调失败: {e}")


async def update_supabase_directly(
    paper_id: str,
    text: Optional[str],
    success: bool
):
    """直接更新 Supabase 数据库"""
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        logger.warning("Supabase 配置不完整，跳过直接更新")
        return
    
    logger.info(f"直接更新 Supabase, paper_id: {paper_id}")
    
    try:
        from supabase import create_client
        
        supabase = create_client(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
        
        update_data = {
            "status": "ready" if success else "failed"
        }
        if success and text:
            update_data["full_text"] = text
        
        supabase.table("papers").update(update_data).eq("id", paper_id).execute()
        logger.info(f"Supabase 更新成功")
        
    except Exception as e:
        logger.error(f"Supabase 更新失败: {e}")


# ============================================
# 后台任务
# ============================================

async def process_pdf_task(
    file_url: str,
    paper_id: str,
    webhook_url: Optional[str]
):
    """后台处理 PDF 任务"""
    logger.info(f"开始处理 PDF: {paper_id}")
    
    try:
        # 下载 PDF
        pdf_bytes = await download_pdf(file_url)
        
        # 提取文本
        text = await extract_text(pdf_bytes)
        
        # 发送回调或直接更新数据库
        if webhook_url:
            await send_webhook_callback(webhook_url, paper_id, text, True)
        else:
            await update_supabase_directly(paper_id, text, True)
        
        logger.info(f"PDF 处理完成: {paper_id}")
        
    except Exception as e:
        logger.error(f"PDF 处理失败: {paper_id}, 错误: {e}")
        
        if webhook_url:
            await send_webhook_callback(webhook_url, paper_id, None, False, str(e))
        else:
            await update_supabase_directly(paper_id, None, False)


# ============================================
# API 端点
# ============================================

@app.get("/health", response_model=HealthResponse)
async def health_check():
    """健康检查端点"""
    return HealthResponse(
        status="healthy",
        service="paperviz-pdf-parser",
        version="1.0.0",
        ocr_enabled=bool(PADDLE_OCR_TOKEN)
    )


@app.post("/parse_pdf", response_model=ParsePDFResponse)
async def parse_pdf(request: ParsePDFRequest, background_tasks: BackgroundTasks):
    """
    解析 PDF 并提取文本
    
    处理流程：
    1. 接收请求后立即返回
    2. 在后台下载 PDF 并提取文本
    3. 通过 webhook 或直接更新数据库
    """
    logger.info(f"收到解析请求: paper_id={request.paper_id}")
    
    # 验证 URL
    if not request.file_url.startswith(('http://', 'https://')):
        raise HTTPException(status_code=400, detail="无效的文件 URL")
    
    # 添加后台任务
    background_tasks.add_task(
        process_pdf_task,
        request.file_url,
        request.paper_id,
        request.webhook_url
    )
    
    return ParsePDFResponse(
        success=True,
        message="PDF 解析任务已启动",
        paper_id=request.paper_id
    )


# ============================================
# 主入口
# ============================================

if __name__ == "__main__":
    import uvicorn
    
    port = int(os.getenv("PORT", "8000"))
    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=port,
        reload=True
    )
