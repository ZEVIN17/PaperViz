"""
PaperViz Python Service — 配置模块
所有设置从环境变量加载。

环境文件加载规则:
1. 根据 APP_ENV 环境变量决定加载 .env.development 或 .env.production
2. 如果 APP_ENV 未设置，默认为 development
3. 搜索路径：当前目录 → 项目根目录 → backend 目录
"""

import os
import sys
from pathlib import Path
from dotenv import load_dotenv

# ── 确定当前环境 ────────────────────────────────────────
APP_ENV = os.getenv("APP_ENV", "development")

# ── 解析 .env 文件路径 ─────────────────────────────────
_this_dir = Path(__file__).resolve().parent
_project_root = _this_dir.parent

# 根据 APP_ENV 确定要加载的 .env 文件名
_env_filename = f".env.{APP_ENV}"

# 搜索路径：从外向内，让内部（当前目录）的配置可以最后覆盖外部
_search_dirs = [_project_root / "backend", _project_root, _this_dir]
_loaded = False

for _base in _search_dirs:
    _env_file = _base / _env_filename
    if _env_file.is_file():
        load_dotenv(_env_file, override=True)
        _loaded = True
        print(f"[PaperViz Config] 已加载环境文件: {_env_file} (APP_ENV={APP_ENV})")

# 兜底：尝试加载 .env 和 .env.local
if not _loaded:
    for _base in _search_dirs:
        _env_file = _base / ".env"
        _env_local = _base / ".env.local"
        if _env_file.is_file():
            load_dotenv(_env_file, override=True)
            _loaded = True
        if _env_local.is_file():
            load_dotenv(_env_local, override=True)
            _loaded = True

if not _loaded:
    load_dotenv()
    print("[PaperViz Config] 警告: 未找到任何 .env 文件，使用系统环境变量", file=sys.stderr)

# ── Supabase ──────────────────────────────────────────────
SUPABASE_URL = os.getenv("SUPABASE_URL", "")
SUPABASE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")

# ── AI - 对话功能（预留）────────────────────────────────
LLM_API_KEY = os.getenv("LLM_API_KEY", "")
LLM_BASE_URL = os.getenv("LLM_BASE_URL", "https://dashscope.aliyuncs.com/compatible-mode/v1")
LLM_MODEL = os.getenv("LLM_MODEL", "qwen-plus")

# ── Cloudflare R2 ─────────────────────────────────────────
R2_ACCOUNT_ID = os.getenv("R2_ACCOUNT_ID", "")
R2_ACCESS_KEY_ID = os.getenv("R2_ACCESS_KEY_ID", "")
R2_SECRET_ACCESS_KEY = os.getenv("R2_SECRET_ACCESS_KEY", "")
R2_BUCKET_NAME = os.getenv("R2_BUCKET_NAME", "paperviz")
R2_PUBLIC_URL = os.getenv("R2_PUBLIC_URL", "")

# ── PaddleOCR (可选) ──────────────────────────────────────
PADDLE_OCR_API_URL = os.getenv("PADDLE_OCR_API_URL", "")
PADDLE_OCR_TOKEN = os.getenv("PADDLE_OCR_TOKEN", "")

# ── 内部 API 鉴权 ────────────────────────────────────────
# 用于微服务间安全通信的内部密钥
INTERNAL_API_KEY = os.getenv("INTERNAL_API_KEY", "")
