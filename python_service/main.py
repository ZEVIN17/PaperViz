"""
PaperViz Translation Service v8.0
==================================
FastAPI web layer that receives translation requests, validates them,
dispatches Celery async tasks, and exposes status/cancel endpoints.

The actual translation work is done by pdf2zh_next 2.0 Python API
running directly inside the Celery worker process.

Start:
    uvicorn main:app --host 0.0.0.0 --port 8000
"""

import logging
import os

import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from slowapi import Limiter
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address

from celery_app import celery_app
from config import PDF2ZH_ENGINE
from schemas.translate import (
    CancelResponse,
    TranslateRequest,
    TranslateResponse,
    TranslationStatusResponse,
)
from services.supabase_client import (
    get_translation,
    mark_cancelled,
    upsert_translation,
)
from tasks.translate import translate_paper_task

# ── Logging ───────────────────────────────────────────────
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("paperviz.main")

# ── Rate limiter ──────────────────────────────────────────
limiter = Limiter(key_func=get_remote_address)

# ── FastAPI app ───────────────────────────────────────────
app = FastAPI(
    title="PaperViz Translation Service",
    version="8.0.0",
    description="PDF translation orchestrator powered by PDFMathTranslate-next 2.0",
)
app.state.limiter = limiter


@app.exception_handler(RateLimitExceeded)
async def _rate_limit_handler(request: Request, exc: RateLimitExceeded):
    return JSONResponse(
        status_code=429,
        content={"error": "请求过于频繁，请稍后再试。"},
    )


app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# ── Health check ──────────────────────────────────────────

@app.get("/health")
async def health():
    """Service health + dependency status."""
    # Check pdf2zh_next is importable
    pdf2zh_ok = False
    pdf2zh_version = "unknown"
    try:
        import pdf2zh_next
        pdf2zh_version = getattr(pdf2zh_next, "__version__", "unknown")
        pdf2zh_ok = True
    except ImportError:
        pass

    # Check Celery workers
    celery_ok = False
    try:
        inspector = celery_app.control.inspect(timeout=3)
        workers = inspector.ping()
        celery_ok = bool(workers)
    except Exception:
        pass

    overall = "ok" if (pdf2zh_ok and celery_ok) else "degraded"
    return {
        "status": overall,
        "service": "paperviz-translation",
        "version": "8.0.0",
        "pdf2zh_next": {
            "version": pdf2zh_version,
            "available": pdf2zh_ok,
            "engine": PDF2ZH_ENGINE,
            "mode": "in-process (Python API)",
        },
        "celery": {"healthy": celery_ok},
    }


# ── POST /translate ──────────────────────────────────────

@app.post("/translate", response_model=TranslateResponse)
@limiter.limit("5/minute")
async def start_translation(req: TranslateRequest, request: Request):
    """Submit a new translation task (or return existing progress)."""
    logger.info(
        f"POST /translate — paper_id={req.paper_id}, mode={req.mode}"
    )

    # Check for existing translation
    existing = get_translation(req.paper_id)
    if existing:
        # Check if mode matches
        existing_mode = existing.get("translation_mode")
        # If mode differs and we want to enforce re-translation, we skip this early return.
        # But if mode matches, we return existing status.
        if existing_mode == req.mode:
            status = existing.get("status", "")
            if status == "completed":
                return TranslateResponse(
                    success=True,
                    paper_id=req.paper_id,
                    message="翻译已完成",
                )
            if status in ("queued", "downloading", "translating", "uploading",
                          "pending", "extracting"):
                return TranslateResponse(
                    success=True,
                    celery_task_id=existing.get("celery_task_id"),
                    paper_id=req.paper_id,
                    message=f"翻译进行中 (状态: {status})",
                )

    # Create initial DB record
    upsert_translation(req.paper_id, {
        "status": "queued",
        "translation_mode": req.mode,
        "translate_engine": "pdf2zh_next",
        "error_message": None,
        "progress_percent": 0,
        "progress_current": 0,
        "progress_total": 0,
        "translated_pdf_url": None,
        "retry_count": 0,
    })

    # Dispatch Celery task
    task = translate_paper_task.delay(
        paper_id=req.paper_id,
        file_url=req.file_url,
        mode=req.mode,
    )

    upsert_translation(req.paper_id, {"celery_task_id": task.id})

    logger.info(f"[{req.paper_id}] Celery task dispatched → {task.id}")
    return TranslateResponse(
        success=True,
        celery_task_id=task.id,
        paper_id=req.paper_id,
        message="翻译任务已提交",
    )


# ── GET /translate/status/{paper_id} ─────────────────────

@app.get(
    "/translate/status/{paper_id}",
    response_model=TranslationStatusResponse,
)
async def get_translate_status(paper_id: str):
    """Query current translation status and progress."""
    record = get_translation(paper_id)
    if not record:
        return TranslationStatusResponse(
            paper_id=paper_id, status="not_found"
        )

    return TranslationStatusResponse(
        paper_id=paper_id,
        status=record.get("status", "unknown"),
        translation_mode=record.get("translation_mode"),
        progress_percent=record.get("progress_percent", 0),
        progress_current=record.get("progress_current", 0),
        progress_total=record.get("progress_total", 0),
        translated_pdf_url=record.get("translated_pdf_url"),
        error_message=record.get("error_message"),
        celery_task_id=record.get("celery_task_id"),
        translate_engine=record.get("translate_engine"),
        retry_count=record.get("retry_count", 0),
        started_at=record.get("started_at"),
        completed_at=record.get("completed_at"),
    )


# ── POST /translate/cancel/{paper_id} ────────────────────

@app.post(
    "/translate/cancel/{paper_id}",
    response_model=CancelResponse,
)
async def cancel_translation(paper_id: str):
    """Cancel an in-progress translation task."""
    record = get_translation(paper_id)
    if not record:
        raise HTTPException(status_code=404, detail="翻译记录不存在")

    status = record.get("status", "")
    if status in ("completed", "failed", "cancelled"):
        return CancelResponse(
            success=False,
            message=f"无法取消: 当前状态为 {status}",
        )

    # Revoke Celery task
    celery_task_id = record.get("celery_task_id")
    if celery_task_id:
        celery_app.control.revoke(celery_task_id, terminate=True)
        logger.info(f"[{paper_id}] Celery task {celery_task_id} revoked")

    mark_cancelled(paper_id)
    return CancelResponse(success=True, message="翻译任务已取消")


# ── Legacy endpoint (backward compat) ────────────────────

@app.post("/parse_pdf")
async def parse_pdf_legacy(request: Request):
    """Legacy endpoint kept for backward compatibility."""
    body = await request.json()
    req = TranslateRequest(
        paper_id=body.get("paper_id", ""),
        file_url=body.get("file_url", ""),
    )
    return await start_translation(req, request)


# ── Entrypoint ────────────────────────────────────────────

if __name__ == "__main__":
    port = int(os.getenv("PORT", "8000"))
    logger.info(f"PaperViz Translation Service v8.0 starting on :{port}")
    logger.info(f"  pdf2zh engine : {PDF2ZH_ENGINE}")
    uvicorn.run(app, host="0.0.0.0", port=port)
