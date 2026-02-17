"""
Celery task: translate a PDF paper via PDFMathTranslate-next 2.0 Python API.

Workflow
--------
1. Download PDF from R2 / URL
2. Validate file (MIME type, size <= 50 MB, pages <= 100)
3. Call pdf2zh_next.do_translate_async_stream (in-process, async)
4. Stream progress events -> sync each update to Supabase
5. Upload translated PDF(s) to R2
6. Update Supabase -> status = completed

Retry policy: up to 2 automatic retries for transient errors.
Validation failures are rejected immediately (no retry).
"""

import asyncio
import logging
import os
import shutil
import tempfile
from datetime import datetime, timezone
from pathlib import Path

import fitz  # PyMuPDF — used only for page-count validation
from celery import Task
from celery.exceptions import Reject, SoftTimeLimitExceeded

from celery_app import celery_app
from config import TRANSLATE_MAX_FILE_SIZE, TRANSLATE_MAX_PAGES
from exceptions import (
    FileValidationError,
    StorageError,
    TranslationError,
)
from services.pdf2zh_next_config import WORK_DIR, build_settings
from services.r2_storage import download_pdf, upload_pdf
from services.supabase_client import upsert_translation, mark_failed

logger = logging.getLogger("paperviz.tasks.translate")

# Ensure work directories exist
WORK_DIR.mkdir(parents=True, exist_ok=True)
(WORK_DIR / "output").mkdir(parents=True, exist_ok=True)


# ── File validation ──────────────────────────────────────

def _validate_pdf(pdf_bytes: bytes) -> int:
    """
    Validate the downloaded PDF.

    Returns page count.
    Raises FileValidationError if invalid (not retryable).
    """
    size_mb = len(pdf_bytes) / (1024 * 1024)
    max_mb = TRANSLATE_MAX_FILE_SIZE / (1024 * 1024)
    if len(pdf_bytes) > TRANSLATE_MAX_FILE_SIZE:
        raise FileValidationError(
            f"文件过大: {size_mb:.1f}MB (上限 {max_mb:.0f}MB)"
        )

    if not pdf_bytes[:5] == b"%PDF-":
        raise FileValidationError("不是有效的 PDF 文件")

    try:
        doc = fitz.open(stream=pdf_bytes, filetype="pdf")
        page_count = len(doc)
        doc.close()
    except Exception as e:
        raise FileValidationError(f"无法读取 PDF: {e}")

    if page_count == 0:
        raise FileValidationError("PDF 没有页面")
    if page_count > TRANSLATE_MAX_PAGES:
        raise FileValidationError(
            f"页数过多: {page_count} 页 (上限 {TRANSLATE_MAX_PAGES} 页)"
        )

    return page_count


# ── Async translation runner ─────────────────────────────

async def _run_translation(
    paper_id: str,
    input_pdf_path: Path,
    mode: str,
    page_count: int,
) -> dict:
    """
    Run pdf2zh_next translation via async streaming API.

    Returns dict with output paths: {mono, dual, no_watermark_mono, no_watermark_dual}
    """
    from pdf2zh_next.high_level import do_translate_async_stream

    settings = build_settings(mode=mode)
    output_paths = {}
    last_progress_update = 0

    async for event in do_translate_async_stream(settings, input_pdf_path):
        etype = event.get("type")

        if etype in ("progress_start", "progress_update", "progress_end"):
            overall = event.get("overall_progress", 0)
            stage = event.get("stage", "")
            stage_current = event.get("stage_current", 0)
            stage_total = event.get("stage_total", 0)

            # Throttle DB updates: only write when progress changes >= 2%
            int_progress = int(overall)
            if int_progress - last_progress_update >= 2 or etype == "progress_end":
                last_progress_update = int_progress
                upsert_translation(paper_id, {
                    "progress_percent": int_progress,
                    "progress_current": stage_current,
                    "progress_total": stage_total,
                })
                logger.info(
                    f"[{paper_id}] {stage} — {overall:.1f}% "
                    f"(step {stage_current}/{stage_total})"
                )

        elif etype == "error":
            error_msg = event.get("error", "Unknown error")
            error_type = event.get("error_type", "UnknownError")
            details = event.get("details", "")
            logger.error(
                f"[{paper_id}] pdf2zh error: {error_type}: {error_msg}"
            )
            if details:
                logger.error(f"[{paper_id}] Details: {details[:500]}")
            raise TranslationError(f"{error_type}: {error_msg}")

        elif etype == "finish":
            result = event["translate_result"]
            output_paths = {
                "mono": getattr(result, "mono_pdf_path", None),
                "dual": getattr(result, "dual_pdf_path", None),
                "no_watermark_mono": getattr(result, "no_watermark_mono_pdf_path", None),
                "no_watermark_dual": getattr(result, "no_watermark_dual_pdf_path", None),
            }
            total_seconds = getattr(result, "total_seconds", 0)
            logger.info(
                f"[{paper_id}] Translation finished in {total_seconds:.1f}s"
            )
            break

    return output_paths


# ── Celery task ──────────────────────────────────────────

@celery_app.task(
    bind=True,
    name="tasks.translate_paper",
    max_retries=2,
    default_retry_delay=30,
    soft_time_limit=1800,
    time_limit=2100,
    acks_late=True,
    reject_on_worker_lost=True,
)
def translate_paper_task(
    self: Task,
    paper_id: str,
    file_url: str,
    mode: str = "dual",
) -> dict:
    """
    Main translation pipeline using pdf2zh_next 2.0 Python API.

    Parameters
    ----------
    paper_id : str
        UUID of the paper in the ``papers`` table.
    file_url : str
        R2 key or full URL pointing to the original PDF.
    mode : str
        ``"mono"`` (Chinese only) or ``"dual"`` (bilingual side-by-side).
    """
    attempt = self.request.retries + 1
    logger.info(
        f"[{paper_id}] Starting translation "
        f"(mode={mode}, attempt={attempt}/{self.max_retries + 1})"
    )

    # Create a unique temp directory for this task
    task_dir = Path(tempfile.mkdtemp(prefix=f"pdf2zh_{paper_id[:8]}_"))
    input_pdf_path = task_dir / f"{paper_id}.pdf"

    try:
        # ── Step 1: mark downloading ─────────────────
        upsert_translation(paper_id, {
            "status": "downloading",
            "celery_task_id": self.request.id,
            "translation_mode": mode,
            "translate_engine": "pdf2zh_next",
            "retry_count": self.request.retries,
            "started_at": datetime.now(timezone.utc).isoformat(),
            "error_message": None,
            "translated_pdf_url": None,
        })

        logger.info(f"[{paper_id}] Downloading PDF …")
        pdf_bytes = download_pdf(file_url)
        logger.info(f"[{paper_id}] Downloaded {len(pdf_bytes)} bytes")

        # ── Step 2: validate ─────────────────────────
        page_count = _validate_pdf(pdf_bytes)
        logger.info(
            f"[{paper_id}] Validation OK — "
            f"{page_count} pages, {len(pdf_bytes) / 1024 / 1024:.1f} MB"
        )

        # Save input PDF to temp file (pdf2zh_next requires file path)
        input_pdf_path.write_bytes(pdf_bytes)

        upsert_translation(paper_id, {
            "status": "translating",
            "source_file_size": len(pdf_bytes),
            "source_page_count": page_count,
            "progress_total": page_count,
            "progress_current": 0,
            "progress_percent": 0,
            "total_paragraphs": page_count,
            "translated_count": 0,
        })

        # ── Step 3+4: translate via pdf2zh_next async stream ──
        logger.info(f"[{paper_id}] Starting pdf2zh_next translation …")
        output_paths = asyncio.run(
            _run_translation(paper_id, input_pdf_path, mode, page_count)
        )
        logger.info(f"[{paper_id}] Output paths: {output_paths}")

        # ── Step 5: upload to R2 ─────────────────────
        upsert_translation(paper_id, {
            "status": "uploading",
            "progress_percent": 95,
        })

        # Pick the best available output:
        # prefer no-watermark > normal, prefer requested mode
        target_path = None
        for candidate_key in [
            f"no_watermark_{mode}",
            mode,
            "no_watermark_dual" if mode != "dual" else "no_watermark_mono",
            "dual" if mode != "dual" else "mono",
        ]:
            candidate = output_paths.get(candidate_key)
            if candidate and Path(str(candidate)).exists():
                target_path = Path(str(candidate))
                break

        if not target_path:
            raise TranslationError(
                f"翻译完成但未找到输出文件: {output_paths}"
            )

        translated_pdf = target_path.read_bytes()
        logger.info(
            f"[{paper_id}] Read translated PDF: {len(translated_pdf)} bytes"
        )

        r2_key = f"papers/{paper_id}/translated_{mode}.pdf"
        translated_pdf_url = upload_pdf(translated_pdf, r2_key)
        logger.info(f"[{paper_id}] Uploaded → {translated_pdf_url}")

        # ── Step 6: done ─────────────────────────────
        upsert_translation(paper_id, {
            "status": "completed",
            "progress_percent": 100,
            "progress_current": page_count,
            "progress_total": page_count,
            "translated_count": page_count,
            "total_paragraphs": page_count,
            "translated_pdf_url": translated_pdf_url,
            "immersive_pdf_url": translated_pdf_url,
            "completed_at": datetime.now(timezone.utc).isoformat(),
            "error_message": None,
        })

        logger.info(
            f"[{paper_id}] Translation completed "
            f"({page_count} pages, mode={mode})"
        )
        return {
            "paper_id": paper_id,
            "status": "completed",
            "url": translated_pdf_url,
        }

    # ── Error handling ────────────────────────────────────

    except FileValidationError as e:
        logger.error(f"[{paper_id}] Validation failed: {e}")
        mark_failed(paper_id, str(e))
        raise Reject(str(e), requeue=False)

    except SoftTimeLimitExceeded:
        logger.error(f"[{paper_id}] Task timed out (>30 min)")
        mark_failed(paper_id, "翻译超时 (超过 30 分钟)")
        raise

    except (TranslationError, StorageError) as e:
        logger.error(
            f"[{paper_id}] Retryable error (attempt {attempt}): {e}"
        )
        if self.request.retries >= self.max_retries:
            mark_failed(
                paper_id,
                f"翻译失败 (已重试 {self.max_retries} 次): {e}",
            )
            raise
        upsert_translation(paper_id, {
            "retry_count": self.request.retries + 1,
            "error_message": f"正在重试 … ({e})",
        })
        raise self.retry(exc=e)

    except Exception as e:
        logger.error(f"[{paper_id}] Unexpected error: {e}", exc_info=True)
        if self.request.retries >= self.max_retries:
            mark_failed(paper_id, f"未知错误: {e}")
            raise
        raise self.retry(exc=e)

    finally:
        # Clean up temp files
        if task_dir.exists():
            try:
                shutil.rmtree(task_dir, ignore_errors=True)
            except Exception:
                pass
