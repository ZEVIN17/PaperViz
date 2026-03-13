"""
PaperViz Python Service v9.0
=============================
通用 Python 后端服务（不包含 AGPL 许可代码）。
翻译功能已迁移至独立的 translation_service。

本服务保留用于后续 AI 对话等功能的开发。

启动:
    uvicorn main:app --host 0.0.0.0 --port 8000
"""

import logging
import os
import uuid
from typing import Optional

import uvicorn
from fastapi import FastAPI, Request, HTTPException, Security, Depends
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.security import APIKeyHeader
from pydantic import BaseModel

from services.supabase_client import get_supabase_client
from tasks.etl_tasks import process_paper_etl

# ── 日志 ───────────────────────────────────────────────
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("paperviz.python_service")

# ── FastAPI 应用 ─────────────────────────────────────
app = FastAPI(
    title="PaperViz Python Service",
    version="9.0.0",
    description="通用 Python 后端服务（AI 对话等功能预留）",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── 内部服务鉴权配置 ─────────────────────────────────────
INTERNAL_SECRET: str = os.getenv("PYTHON_API_SECRET", "")
if not INTERNAL_SECRET:
    logger.warning("WARNING: PYTHON_API_SECRET not set! Internal API will reject all requests.")
    INTERNAL_SECRET = None  # 禁用内部 API 调用

api_key_header = APIKeyHeader(name="X-Internal-Secret", auto_error=False)


async def verify_internal_secret(api_key: Optional[str] = Security(api_key_header)) -> str:
    """验证内部服务调用密钥。"""
    if INTERNAL_SECRET is None:
        raise HTTPException(status_code=503, detail="Internal API authentication not configured")
    if api_key != INTERNAL_SECRET:
        raise HTTPException(status_code=403, detail="Invalid internal secret")
    return api_key


# ── 健康检查 ──────────────────────────────────────────

@app.get("/health")
async def health():
    """服务健康状态。"""
    return {
        "status": "ok",
        "service": "paperviz-python-service",
        "version": "9.0.0",
        "note": "翻译功能已迁移至 translation_service",
    }


# ── AI 阅读助手 ETL 接口 ────────────────────────────────

class ETLTriggerRequest(BaseModel):
    paper_id: str
    user_id: str

@app.post("/api/etl/trigger", dependencies=[Depends(verify_internal_secret)])
async def trigger_etl(req: ETLTriggerRequest):
    """触发论文 ETL 解析任务。"""
    supabase = get_supabase_client()
    try:
        res = supabase.table("papers").select("file_url, parse_status").eq("id", req.paper_id).execute()
        if not res.data:
            raise HTTPException(status_code=404, detail="Paper not found")

        paper = res.data[0]
        if paper.get("parse_status") in ["parsing", "parsed"]:
            return {"status": "already_processed_or_processing"}

        task_id = str(uuid.uuid4())
        supabase.table("etl_tasks").insert({
            "id": task_id,
            "paper_id": req.paper_id,
            "user_id": req.user_id,
            "status": "pending",
            "progress": 0
        }).execute()

        # 异步触发Celery任务
        process_paper_etl.delay(req.paper_id, req.user_id, paper["file_url"], task_id)

        # 更新论文状态
        supabase.table("papers").update({
            "parse_status": "parsing",
            "parse_progress": 0
        }).eq("id", req.paper_id).execute()

        logger.info(f"[ETL] Task {task_id} triggered for paper {req.paper_id}")
        return {"task_id": task_id, "status": "pending"}
    except Exception as e:
        logger.error(f"Failed to trigger ETL: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/etl/status/{task_id}", dependencies=[Depends(verify_internal_secret)])
async def get_etl_status(task_id: str):
    """查询 ETL 解析进度。"""
    supabase = get_supabase_client()
    try:
        res = supabase.table("etl_tasks").select("status, progress, error_msg").eq("id", task_id).execute()
        if not res.data:
            raise HTTPException(status_code=404, detail="Task not found")
        return res.data[0]
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ── 入口点 ────────────────────────────────────────────

import httpx

TRANSLATION_SERVICE_URL = os.getenv("TRANSLATION_SERVICE_URL", "http://localhost:8001")
INTERNAL_API_KEY = os.getenv("INTERNAL_API_KEY", "")


@app.post("/parse_pdf")
async def parse_pdf_proxy(request: Request):
    """代理路由：将 parse_pdf 请求转发到翻译服务。"""
    try:
        body = await request.json()
        
        async with httpx.AsyncClient() as client:
            response = await client.post(
                f"{TRANSLATION_SERVICE_URL}/parse_pdf",
                json=body,
                headers={
                    "Content-Type": "application/json",
                    "X-Internal-Token": INTERNAL_API_KEY,
                },
                timeout=30.0,
            )
            
        if response.status_code != 200:
            logger.error(f"parse_pdf proxy failed: {response.status_code} - {response.text}")
            return JSONResponse(
                status_code=response.status_code,
                content=response.json() if response.text else {"error": "Translation service error"}
            )
            
        return JSONResponse(content=response.json())
        
    except httpx.RequestError as e:
        logger.error(f"parse_pdf proxy connection error: {e}")
        raise HTTPException(status_code=502, detail="Cannot connect to translation service")
    except Exception as e:
        logger.error(f"parse_pdf proxy error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


if __name__ == "__main__":
    port = int(os.getenv("PORT", "8000"))
    logger.info(f"PaperViz Python Service v9.0 starting on :{port}")
    uvicorn.run(app, host="0.0.0.0", port=port)
