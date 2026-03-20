# ============================================
# PaperViz Python Service v9.0
# 通用 Python 后端（不包含 AGPL 许可代码）
# 翻译功能已迁移至 translation_service
# ============================================

FROM python:3.11-slim

WORKDIR /app

# 系统依赖
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    && rm -rf /var/lib/apt/lists/*

# Python 依赖 - 使用国内镜像源
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt -i https://mirrors.aliyun.com/pypi/simple/ --timeout 600 || \
    pip install --no-cache-dir -r requirements.txt --timeout 600

# 应用代码
COPY config.py main.py celery_app.py exceptions.py ./
COPY schemas/ ./schemas/
COPY services/ ./services/
COPY tasks/ ./tasks/
COPY etl/ ./etl/

# 设置 PYTHONPATH
ENV PYTHONPATH=/app

# 非 root 用户
RUN useradd -m -u 1001 appuser && \
    chown -R appuser:appuser /app
USER appuser

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
    CMD curl -sf http://localhost:8000/health || exit 1

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
