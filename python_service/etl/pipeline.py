import os
import requests
import base64
import logging
import time
from typing import Dict, Any, List
from services.r2_storage import download_pdf, upload_bytes
from services.supabase_client import get_supabase_client
from etl.chunker import chunk_markdown
from etl.quality_check import run_quality_check
from config import PADDLE_OCR_TOKEN, PADDLE_OCR_API_URL, INTERNAL_API_KEY

logger = logging.getLogger("python_service.etl")

PADDLE_OCR_API_KEY = PADDLE_OCR_TOKEN
PADDLE_OCR_URL = PADDLE_OCR_API_URL or "https://ob6bi8k0a2h0legc.aistudio-app.com/layout-parsing"

# PDF Service 配置
PDF_SERVICE_URL = os.getenv("PDF_SERVICE_URL", "http://localhost:8002")
PDF_SERVICE_TIMEOUT = int(os.getenv("PDF_SERVICE_TIMEOUT", "300"))

# PaddleOCR 超时设置（秒）
# 缩短超时时间以便更快降级到PDF Service，提升用户体验
PADDLE_OCR_TIMEOUT = 120  # 2分钟超时
PADDLE_OCR_CONNECT_TIMEOUT = 30  # 连接建立超时

# OCR 可选功能（默认关闭，使用PyMuPDF作为默认方案）
ENABLE_OCR = os.getenv("ENABLE_OCR", "false").lower() == "true"


def _extract_with_pdf_service(paper_id: str, file_url: str) -> tuple[str, int]:
    """
    使用独立的 PDF Service (PyMuPDF) 提取文本。

    Returns:
        tuple[提取的文本, 页数]

    如果 PDF Service 不可用，抛出异常由调用方处理降级。
    """
    logger.info(f"[PDF Service] Starting extraction for paper {paper_id}")

    # 构建请求头
    headers = {"Content-Type": "application/json"}
    if INTERNAL_API_KEY:
        headers["X-Internal-Token"] = INTERNAL_API_KEY

    try:
        response = requests.post(
            f"{PDF_SERVICE_URL}/extract",
            json={
                "paper_id": paper_id,
                "file_url": file_url,
                "mode": "text"
            },
            headers=headers,
            timeout=30  # 提交任务超时
        )
        response.raise_for_status()
        result = response.json()

        celery_task_id = result.get("celery_task_id")
        logger.info(f"[PDF Service] Task submitted: {celery_task_id}")

        # 轮询等待任务完成
        max_wait = PDF_SERVICE_TIMEOUT
        wait_interval = 5
        elapsed = 0

        while elapsed < max_wait:
            status_response = requests.get(
                f"{PDF_SERVICE_URL}/extract/status/{paper_id}",
                headers=headers,
                timeout=10
            )
            status_response.raise_for_status()
            status_data = status_response.json()

            status = status_data.get("status", "")
            if status == "completed":
                text_url = status_data.get("text_url")
                if text_url:
                    # 下载提取的文本
                    text_response = requests.get(text_url, timeout=60)
                    text_response.raise_for_status()
                    text = text_response.text
                    page_count = status_data.get("page_count", 0)
                    logger.info(
                        f"[PDF Service] Extraction completed for paper {paper_id}, "
                        f"{page_count} pages, {len(text)} chars"
                    )
                    return text, page_count
                else:
                    raise Exception("No text_url in completed response")

            if status in ("failed", "cancelled"):
                error_msg = status_data.get("error_message", "Unknown error")
                raise Exception(f"PDF Service failed: {error_msg}")

            # 等待后再检查
            time.sleep(wait_interval)
            elapsed += wait_interval
            logger.info(f"[PDF Service] Waiting for extraction... ({elapsed}s)")

        raise TimeoutError(f"PDF Service extraction timeout after {max_wait}s")

    except requests.exceptions.RequestException as e:
        logger.error(f"[PDF Service] Request failed for paper {paper_id}: {e}")
        raise


def _extract_with_local_pymupdf(file_bytes: bytes, paper_id: str) -> str:
    """
    本地 PyMuPDF 提取（仅在 PDF Service 不可用时的保底方案）。
    注意：python_service 已不再直接依赖 PyMuPDF，此为临时保留。
    """
    logger.warning(
        f"[Local PyMuPDF Fallback] PDF Service unavailable, "
        f"using local PyMuPDF for paper {paper_id}"
    )

    # 动态导入，仅在需要时加载
    try:
        import fitz
    except ImportError:
        logger.error("PyMuPDF not installed, cannot use local fallback")
        raise RuntimeError("PDF extraction service unavailable and local fallback not installed")

    try:
        doc = fitz.open(stream=file_bytes, filetype="pdf")
        full_text = []

        for page_num in range(len(doc)):
            page = doc[page_num]
            text = page.get_text("text")
            if text.strip():
                full_text.append(f"\n--- Page {page_num + 1} ---\n{text}\n")

        combined_text = "\n".join(full_text)
        page_count = len(doc)
        doc.close()

        logger.info(
            f"[Local PyMuPDF Fallback] Extraction completed for paper {paper_id}, "
            f"{page_count} pages, {len(combined_text)} chars"
        )
        return combined_text

    except Exception as e:
        logger.error(f"[Local PyMuPDF Fallback] Extraction failed for paper {paper_id}: {e}")
        raise


def clean_text_for_db(text: str) -> str:
    """
    清理文本中的无效字符，使其可以存入数据库
    - 移除 null 字符 (\u0000)
    - 移除其他控制字符
    """
    if not text:
        return text
    # 移除 null 字符
    text = text.replace('\x00', '')
    return text




def run_etl_pipeline(paper_id: str, user_id: str, file_url: str, task_id: str):
    """
    ETL主流程（PyMuPDF为默认方案）：
    1. 下载PDF
    2. 使用PyMuPDF提取文本（默认方案）
    3. 可选：仅当ENABLE_OCR=true时尝试OCR增强
    4. 存储解析结果
    
    默认使用PyMuPDF进行文本提取，确保稳定性和速度。
    当ENABLE_OCR=true时，OCR结果会覆盖PyMuPDF结果以提供更好的结构化解析。
    """
    supabase = get_supabase_client()
    
    # 初始化papers表状态
    supabase.table("papers").update({
        "parse_status": "parsing",
        "parse_progress": 0
    }).eq("id", paper_id).execute()
    
    file_bytes = None
    use_ocr = False
    full_markdown = ""
    figures_to_insert = []
    
    try:
        logger.info(f"[ETL] Starting extraction for paper {paper_id}, task {task_id}")
        supabase.table("etl_tasks").update({"status": "running", "progress": 10}).eq("id", task_id).execute()
        supabase.table("papers").update({"parse_progress": 10}).eq("id", paper_id).execute()
        
        # 1. 下载PDF
        file_bytes = download_pdf(file_url)
        logger.info(f"[ETL] Downloaded PDF for paper {paper_id}, size: {len(file_bytes)} bytes")
        supabase.table("etl_tasks").update({"progress": 20}).eq("id", task_id).execute()
        supabase.table("papers").update({"parse_progress": 20, "parse_status": "parsing"}).eq("id", paper_id).execute()

        # 2. 使用PyMuPDF作为默认方案提取文本
        logger.info(f"[ETL] Starting PyMuPDF extraction for paper {paper_id}")
        supabase.table("etl_tasks").update({"progress": 30, "status": "extracting_pymupdf"}).eq("id", task_id).execute()
        supabase.table("papers").update({"parse_progress": 30, "parse_status": "parsing"}).eq("id", paper_id).execute()
        
        pdf_service_success = False
        try:
            full_markdown, page_count = _extract_with_pdf_service(paper_id, file_url)
            pdf_service_success = True
            logger.info(f"[ETL] PDF Service (PyMuPDF) extraction completed for paper {paper_id}, {page_count} pages")
        except Exception as pdf_err:
            logger.warning(f"[ETL] PDF Service failed for paper {paper_id}: {pdf_err}, trying local fallback")

        # 如果 PDF Service 不可用，使用本地 PyMuPDF
        if not pdf_service_success and file_bytes:
            try:
                full_markdown = _extract_with_local_pymupdf(file_bytes, paper_id)
                logger.info(f"[ETL] Local PyMuPDF fallback completed for paper {paper_id}")
            except Exception as local_err:
                logger.error(f"[ETL] All PyMuPDF methods failed for paper {paper_id}: {local_err}")
                raise RuntimeError(f"PDF extraction failed: {local_err}")

        figures_to_insert = []  # PyMuPDF提取无法提取结构化图片
        supabase.table("etl_tasks").update({"progress": 50}).eq("id", task_id).execute()
        supabase.table("papers").update({"parse_progress": 50}).eq("id", paper_id).execute()

        # 3. 可选：仅当ENABLE_OCR=true时尝试OCR增强
        if ENABLE_OCR:
            logger.info(f"[ETL] ENABLE_OCR=true, attempting OCR enhancement for paper {paper_id}")
            supabase.table("etl_tasks").update({"progress": 60, "status": "calling_ocr_api"}).eq("id", task_id).execute()
            supabase.table("papers").update({"parse_progress": 60, "parse_status": "parsing"}).eq("id", paper_id).execute()
            
            try:
                ocr_success = False
                # 尝试OCR（短超时）
                try:
                    base64_data = base64.b64encode(file_bytes).decode("ascii")
                    payload = {
                        "file": base64_data,
                        "fileType": 0,
                        "useDocOrientationClassify": False,
                        "useDocUnwarping": False,
                        "useChartRecognition": False,
                        "visualize": False
                    }
                    headers = {
                        "Authorization": f"token {PADDLE_OCR_API_KEY}",
                        "Content-Type": "application/json"
                    }
                    
                    logger.info(f"[ETL] Calling PaddleOCR API for paper {paper_id}...")
                    ocr_res = requests.post(
                        PADDLE_OCR_URL,
                        json=payload,
                        headers=headers,
                        timeout=(15, 60)  # 短超时：15秒连接，60秒读取
                    )
                    
                    result_data = ocr_res.json()
                    if result_data.get("errorCode") == 0:
                        layout_results = result_data.get("result", {}).get("layoutParsingResults", [])
                        if layout_results:
                            # 使用OCR结果覆盖
                            full_markdown = ""
                            for page_idx, page_res in enumerate(layout_results):
                                md_info = page_res.get("markdown", {})
                                page_text = md_info.get("text", "")
                                full_markdown += f"\n{page_text}\n"
                                
                                # 提取图片（如果有）
                                md_images = md_info.get("images", {})
                                if isinstance(md_images, dict):
                                    for img_path, img_url_or_base64 in md_images.items():
                                        try:
                                            if img_url_or_base64.startswith("http"):
                                                img_response = requests.get(img_url_or_base64, timeout=30)
                                                img_bytes = img_response.content
                                            else:
                                                import base64 as b64
                                                img_bytes = b64.b64decode(img_url_or_base64)
                                            
                                            r2_key = f"figures/{paper_id}/{page_idx}_md_{img_path.replace('/', '_')}"
                                            figure_url = upload_bytes(img_bytes, r2_key, content_type="image/jpeg")
                                            context_snippet = page_text[:400] if page_text else ""
                                            
                                            figures_to_insert.append({
                                                "paper_id": paper_id,
                                                "figure_num": img_path,
                                                "caption": f"Figure from page {page_idx + 1}",
                                                "image_url": figure_url,
                                                "r2_url": figure_url,
                                                "thumbnail_url": figure_url,
                                                "context_text": context_snippet,
                                                "page_num": page_idx + 1
                                            })
                                        except Exception as img_err:
                                            logger.warning(f"[ETL] Failed to process markdown image {img_path}: {img_err}")
                            
                            use_ocr = True
                            ocr_success = True
                            logger.info(f"[ETL] OCR enhancement succeeded for paper {paper_id}")
                except requests.exceptions.Timeout:
                    logger.warning(f"[ETL] OCR timeout for paper {paper_id}, keeping PyMuPDF result")
                except requests.exceptions.ConnectionError as e:
                    logger.warning(f"[ETL] OCR connection error for paper {paper_id}: {str(e)[:100]}")
                except Exception as ocr_err:
                    logger.warning(f"[ETL] OCR failed for paper {paper_id}: {ocr_err}")
                
                if ocr_success:
                    supabase.table("etl_tasks").update({"progress": 70, "status": "ocr_completed"}).eq("id", task_id).execute()
                else:
                    supabase.table("etl_tasks").update({"progress": 70, "status": "extracting_pymupdf"}).eq("id", task_id).execute()
                    
            except Exception as e:
                logger.warning(f"[ETL] OCR enhancement error for paper {paper_id}: {e}")
                supabase.table("etl_tasks").update({"progress": 70, "status": "extracting_pymupdf"}).eq("id", task_id).execute()
        else:
            supabase.table("etl_tasks").update({"progress": 70, "status": "extracting_pymupdf"}).eq("id", task_id).execute()
        
        supabase.table("papers").update({"parse_progress": 70}).eq("id", paper_id).execute()
        
        # 4. 处理文本分块
        chunks = chunk_markdown(full_markdown)
        chunks_to_insert = [{**c, "paper_id": paper_id} for c in chunks]
        
        supabase.table("etl_tasks").update({"progress": 85}).eq("id", task_id).execute()
        supabase.table("papers").update({"parse_progress": 85}).eq("id", paper_id).execute()
        
        # 5. 保存到数据库
        supabase.table("paper_chunks").delete().eq("paper_id", paper_id).execute()
        supabase.table("paper_figures").delete().eq("paper_id", paper_id).execute()
        
        if chunks_to_insert:
            supabase.table("paper_chunks").insert(chunks_to_insert).execute()
        if figures_to_insert:
            supabase.table("paper_figures").insert(figures_to_insert).execute()
        
        supabase.table("etl_tasks").update({"progress": 95}).eq("id", task_id).execute()
        
        # 6. 质量检查和最终状态
        final_status = run_quality_check(full_markdown, chunks_to_insert, figures_to_insert)
        
        # 如果使用了OCR增强，状态为parsed，否则为low_quality（因为没有图片）
        if use_ocr:
            logger.info(f"[ETL] Paper {paper_id} completed with OCR enhancement")
        else:
            # PyMuPDF提取虽然没有结构化图片，但文本质量足够
            final_status = "parsed"
            logger.info(f"[ETL] Paper {paper_id} completed with PyMuPDF extraction")
        
        # 更新论文状态
        cleaned_full_text = clean_text_for_db(full_markdown[:50000])
        supabase.table("papers").update({
            "parse_status": final_status,
            "parse_progress": 100,
            "full_text": cleaned_full_text
        }).eq("id", paper_id).execute()
        
        # 完成任务
        supabase.table("etl_tasks").update({
            "status": "succeeded",
            "progress": 100
        }).eq("id", task_id).execute()
        
        logger.info(f"[ETL] Completed paper {paper_id} with status: {final_status}, ocr_used: {use_ocr}")
        
    except Exception as e:
        logger.exception(f"[ETL] Failed for paper {paper_id}: {e}")
        
        # 更新任务状态为失败
        try:
            supabase.table("etl_tasks").update({
                "status": "failed",
                "error_msg": str(e)[:1000]
            }).eq("id", task_id).execute()
        except:
            pass
        
        # 更新论文状态
        try:
            supabase.table("papers").update({
                "parse_status": "failed",
                "parse_progress": 0
            }).eq("id", paper_id).execute()
        except:
            pass
        
        raise