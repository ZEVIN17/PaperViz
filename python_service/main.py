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

import uvicorn
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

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


# ── 入口点 ────────────────────────────────────────────

if __name__ == "__main__":
    port = int(os.getenv("PORT", "8000"))
    logger.info(f"PaperViz Python Service v9.0 starting on :{port}")
    uvicorn.run(app, host="0.0.0.0", port=port)
