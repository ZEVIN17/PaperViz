# ============================================
# PaperViz Python Translation Service v8.0
# FastAPI (web) + Celery (worker) in one image
# pdf2zh_next 2.0 runs in-process (no separate container)
# ============================================

FROM python:3.11-slim

WORKDIR /app

# System dependencies (pdf2zh_next requires libgl for PDF layout parsing)
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    libgl1 \
    libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

# Python dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Application code
COPY config.py celery_app.py exceptions.py main.py ./
COPY schemas/ ./schemas/
COPY services/ ./services/
COPY tasks/ ./tasks/

# Create temp directories for pdf2zh_next
RUN mkdir -p /tmp/pdf2zh_next/output

# Non-root user
RUN useradd -m -u 1001 appuser && \
    chown -R appuser:appuser /app /tmp/pdf2zh_next
USER appuser

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
    CMD curl -sf http://localhost:8000/health || exit 1

# Default: start both FastAPI and Celery worker
COPY start.sh .
CMD ["bash", "start.sh"]
