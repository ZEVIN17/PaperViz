# ============================================
# PaperViz Translation Service v1.0
# 独立翻译微服务（AGPL-3.0 隔离）
# FastAPI (web) + Celery (worker) 同镜像
# pdf2zh_next 2.0 进程内运行
# ============================================

FROM python:3.11-slim

WORKDIR /app

# 系统依赖（pdf2zh_next 需要 libgl 用于 PDF 布局解析）
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    libgl1 \
    libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

# Python 依赖 - 使用国内镜像源并增加超时时间
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt -i https://mirrors.aliyun.com/pypi/simple/ --timeout 1000 || \
    pip install --no-cache-dir -r requirements.txt --timeout 1000

# 应用代码
COPY config.py celery_app.py exceptions.py main.py ./
COPY schemas/ ./schemas/
COPY services/ ./services/
COPY tasks/ ./tasks/

# 创建 pdf2zh_next 临时目录
RUN mkdir -p /tmp/pdf2zh_next/output

# 非 root 用户
RUN useradd -m -u 1001 appuser && \
    chown -R appuser:appuser /app /tmp/pdf2zh_next
USER appuser

EXPOSE 8001

HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
    CMD curl -sf http://localhost:8001/health || exit 1

# 默认: 同时启动 FastAPI 和 Celery Worker
COPY start.sh .
CMD ["bash", "start.sh"]
