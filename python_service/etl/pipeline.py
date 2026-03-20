import os
import requests
import base64
import logging
import tempfile
from services.r2_storage import download_pdf, upload_bytes
from services.supabase_client import get_supabase_client
from etl.chunker import chunk_markdown
from etl.quality_check import run_quality_check

logger = logging.getLogger("python_service.etl")

PADDLE_OCR_API_KEY = os.getenv("PADDLE_OCR_TOKEN", "")
PADDLE_OCR_URL = os.getenv("PADDLE_OCR_API_URL", "") or "https://ob6bi8k0a2h0legc.aistudio-app.com/layout-parsing"
ENABLE_OCR = os.getenv("ENABLE_OCR", "false").lower() == "true"


def _extract_with_pymupdf(file_bytes: bytes, paper_id: str) -> tuple[str, int]:
    """
    使用 PyMuPDF 直接提取 PDF 文本（主要提取方式）。

    Returns:
        tuple[提取的文本, 页数]
    """
    try:
        import fitz
    except ImportError:
        logger.error("PyMuPDF not installed")
        raise RuntimeError("PyMuPDF is not installed, cannot extract PDF text")

    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=".pdf") as tmp:
            tmp.write(file_bytes)
            tmp_path = tmp.name

        doc = fitz.open(tmp_path)
        pages = []
        for i in range(len(doc)):
            text = doc[i].get_text("text")
            if text.strip():
                pages.append(f"\n--- Page {i + 1} ---\n{text}\n")

        combined = "\n".join(pages)
        page_count = len(doc)
        doc.close()

        logger.info(
            f"[PyMuPDF] Extracted paper {paper_id}: {page_count} pages, "
            f"{len(combined)} chars"
        )
        return combined, page_count

    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.remove(tmp_path)


def clean_text_for_db(text: str) -> str:
    """清理文本中的无效字符，使其可以存入数据库。"""
    if not text:
        return text
    return text.replace('\x00', '')


def run_etl_pipeline(paper_id: str, user_id: str, file_url: str, task_id: str):
    """
    ETL 主流程 — 直接使用本地 PyMuPDF 提取文本：

    1. 下载 PDF
    2. PyMuPDF 提取文本
    3. 可选：OCR 增强（ENABLE_OCR=true）
    4. 分块存储
    """
    supabase = get_supabase_client()

    supabase.table("papers").update({
        "parse_status": "parsing",
        "parse_progress": 0
    }).eq("id", paper_id).execute()

    file_bytes = None
    full_text = ""
    figures = []

    try:
        logger.info(f"[ETL] Starting for paper {paper_id}, task {task_id}")
        supabase.table("etl_tasks").update(
            {"status": "running", "progress": 10}
        ).eq("id", task_id).execute()

        # ── 1. 下载 PDF ─────────────────────────────
        file_bytes = download_pdf(file_url)
        logger.info(f"[ETL] Downloaded PDF: {len(file_bytes)} bytes")
        supabase.table("etl_tasks").update({"progress": 20}).eq("id", task_id).execute()
        supabase.table("papers").update({"parse_progress": 20}).eq("id", paper_id).execute()

        # ── 2. PyMuPDF 提取 ────────────────────────
        logger.info(f"[ETL] Extracting text with PyMuPDF …")
        supabase.table("etl_tasks").update(
            {"progress": 30, "status": "extracting"}
        ).eq("id", task_id).execute()
        supabase.table("papers").update({"parse_progress": 30}).eq("id", paper_id).execute()

        full_text, page_count = _extract_with_pymupdf(file_bytes, paper_id)
        logger.info(f"[ETL] Extracted {len(full_text)} chars from {page_count} pages")
        supabase.table("etl_tasks").update({"progress": 50}).eq("id", task_id).execute()
        supabase.table("papers").update({"parse_progress": 50}).eq("id", paper_id).execute()

        # ── 3. 可选 OCR 增强 ────────────────────────
        if ENABLE_OCR:
            logger.info(f"[ETL] ENABLE_OCR=true, attempting OCR enhancement …")
            supabase.table("etl_tasks").update(
                {"progress": 60, "status": "calling_ocr_api"}
            ).eq("id", task_id).execute()

            try:
                b64 = base64.b64encode(file_bytes).decode("ascii")
                ocr_res = requests.post(
                    PADDLE_OCR_URL,
                    json={
                        "file": b64,
                        "fileType": 0,
                        "useDocOrientationClassify": False,
                        "useDocUnwarping": False,
                        "useChartRecognition": False,
                        "visualize": False,
                    },
                    headers={
                        "Authorization": f"token {PADDLE_OCR_API_KEY}",
                        "Content-Type": "application/json",
                    },
                    timeout=(15, 60),
                )
                result = ocr_res.json()
                if result.get("errorCode") == 0:
                    layouts = result.get("result", {}).get("layoutParsingResults", [])
                    if layouts:
                        full_text = ""
                        for pi, page_res in enumerate(layouts):
                            md = page_res.get("markdown", {})
                            full_text += f"\n{md.get('text', '')}\n"
                            images = md.get("images", {})
                            if isinstance(images, dict):
                                for img_path, img_data in images.items():
                                    try:
                                        if isinstance(img_data, str) and img_data.startswith("http"):
                                            img_bytes = requests.get(img_data, timeout=30).content
                                        else:
                                            import base64 as b64_lib
                                            img_bytes = b64_lib.b64decode(img_data)
                                        r2_key = f"figures/{paper_id}/{pi}_{img_path.replace('/', '_')}"
                                        figure_url = upload_bytes(img_bytes, r2_key, content_type="image/jpeg")
                                        figures.append({
                                            "paper_id": paper_id,
                                            "figure_num": img_path,
                                            "caption": f"Figure from page {pi + 1}",
                                            "image_url": figure_url,
                                            "r2_url": figure_url,
                                            "thumbnail_url": figure_url,
                                            "context_text": md.get("text", "")[:400],
                                            "page_num": pi + 1,
                                        })
                                    except Exception as img_err:
                                        logger.warning(f"[OCR] Image save failed: {img_err}")
                        logger.info(f"[ETL] OCR enhancement succeeded")
            except Exception as ocr_err:
                logger.warning(f"[ETL] OCR failed: {ocr_err}")

            supabase.table("etl_tasks").update({"progress": 70}).eq("id", task_id).execute()
        else:
            supabase.table("etl_tasks").update({"progress": 70, "status": "extracting"}).eq("id", task_id).execute()

        supabase.table("papers").update({"parse_progress": 70}).eq("id", paper_id).execute()

        # ── 4. 分块 ────────────────────────────────
        chunks = chunk_markdown(full_text)
        chunks_to_insert = [{**c, "paper_id": paper_id} for c in chunks]
        logger.info(f"[ETL] Created {len(chunks_to_insert)} chunks")
        supabase.table("etl_tasks").update({"progress": 85}).eq("id", task_id).execute()
        supabase.table("papers").update({"parse_progress": 85}).eq("id", paper_id).execute()

        # ── 5. 保存 ────────────────────────────────
        supabase.table("paper_chunks").delete().eq("paper_id", paper_id).execute()
        supabase.table("paper_figures").delete().eq("paper_id", paper_id).execute()
        if chunks_to_insert:
            supabase.table("paper_chunks").insert(chunks_to_insert).execute()
        if figures:
            supabase.table("paper_figures").insert(figures).execute()

        supabase.table("etl_tasks").update({"progress": 95}).eq("id", task_id).execute()

        # ── 6. 最终状态 ────────────────────────────
        final_status = run_quality_check(full_text, chunks_to_insert, figures)
        if not ENABLE_OCR or not figures:
            final_status = "parsed"

        cleaned = clean_text_for_db(full_text[:50000])
        supabase.table("papers").update({
            "parse_status": final_status,
            "parse_progress": 100,
            "full_text": cleaned,
        }).eq("id", paper_id).execute()

        supabase.table("etl_tasks").update({
            "status": "succeeded",
            "progress": 100,
        }).eq("id", task_id).execute()

        logger.info(f"[ETL] Completed paper {paper_id}: status={final_status}")

    except Exception as e:
        logger.exception(f"[ETL] Failed for paper {paper_id}: {e}")
        try:
            supabase.table("etl_tasks").update({
                "status": "failed",
                "error_msg": str(e)[:1000],
            }).eq("id", task_id).execute()
        except:
            pass
        try:
            supabase.table("papers").update({
                "parse_status": "failed",
                "parse_progress": 0,
            }).eq("id", paper_id).execute()
        except:
            pass
        raise
