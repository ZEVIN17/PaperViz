"""
PaperViz Translation Service — Configuration
All settings loaded from environment variables.
"""

import os
from pathlib import Path
from dotenv import load_dotenv

# Resolve .env from multiple locations (first match wins).
# In Docker: /app/.env (mounted or built-in)
# Locally:   python_service/.env → project root .env → backend/.env
_this_dir = Path(__file__).resolve().parent
_project_root = _this_dir.parent

# Load base .env first, then .env.local to override (same as Next.js convention)
_loaded = False
for _base in [_this_dir, _project_root, _project_root / "backend"]:
    _env_file = _base / ".env"
    _env_local = _base / ".env.local"
    if _env_file.is_file():
        load_dotenv(_env_file, override=True)
        _loaded = True
    if _env_local.is_file():
        load_dotenv(_env_local, override=True)   # .env.local wins
        _loaded = True

if not _loaded:
    load_dotenv()

# ── Supabase ──────────────────────────────────────────────
SUPABASE_URL = os.getenv("SUPABASE_URL", "")
SUPABASE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")

# ── Cloudflare R2 (S3-Compatible Storage) ─────────────────
R2_PUBLIC_URL = os.getenv("R2_PUBLIC_URL", "")
R2_ACCOUNT_ID = os.getenv("R2_ACCOUNT_ID", "")
R2_ACCESS_KEY_ID = os.getenv("R2_ACCESS_KEY_ID", "")
R2_SECRET_ACCESS_KEY = os.getenv("R2_SECRET_ACCESS_KEY", "")
R2_BUCKET_NAME = os.getenv("R2_BUCKET_NAME", "paperviz")

# ── PDFMathTranslate-next 2.0 (in-process via Python API) ─
# Engine type: "qwenmt" (DashScope MT) or "openai" (OpenAI-compatible)
PDF2ZH_ENGINE = os.getenv("PDF2ZH_ENGINE", "qwenmt")

# ── Celery (Redis Broker) ────────────────────────────────
CELERY_BROKER_URL = os.getenv("CELERY_BROKER_URL", "redis://localhost:6379/0")
CELERY_RESULT_BACKEND = os.getenv("CELERY_RESULT_BACKEND", "redis://localhost:6379/1")

# ── Translation Limits ────────────────────────────────────
TRANSLATE_MAX_FILE_SIZE = int(os.getenv("TRANSLATE_MAX_FILE_SIZE", str(50 * 1024 * 1024)))
TRANSLATE_MAX_PAGES = int(os.getenv("TRANSLATE_MAX_PAGES", "100"))
TRANSLATE_TASK_TIMEOUT = int(os.getenv("TRANSLATE_TASK_TIMEOUT", "1800"))

# ── LLM / DashScope (passed to pdf2zh container via env) ─
DASHSCOPE_API_KEY = os.getenv("DASHSCOPE_API_KEY", "")
LLM_TRANSLATE_MODEL = os.getenv("LLM_TRANSLATE_MODEL", "qwen-flash")
