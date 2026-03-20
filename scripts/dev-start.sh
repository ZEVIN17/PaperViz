#!/bin/bash
# ============================================
# PaperViz 本地开发一键启动脚本（测试环境）
# 连接 PaperViz_Test，严禁用于生产部署
#
# 服务编排:
#   1. Redis（Celery Broker）
#   2. Translation Service — Celery Worker（翻译任务执行）
#   3. Translation Service — FastAPI（翻译 API，端口 8001）
#   4. Python Service — FastAPI（通用后端，端口 8000）
#   5. Next.js Backend（端口 3001）
#   6. Vite Frontend（端口 3000）
#
# 使用方法：
#   bash scripts/dev-start.sh        # 启动全部服务
#   bash scripts/dev-start.sh stop   # 停止全部服务
# ============================================

set -e

# ── 颜色定义 ──────────────────────────────────
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
NC='\033[0m' # 无颜色

# ── 项目根目录 ────────────────────────────────
PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOG_DIR="$PROJECT_ROOT/.dev-logs"
mkdir -p "$LOG_DIR"

# PID 文件
PID_FILE="$LOG_DIR/dev-pids.txt"

# ── 停止所有服务 ──────────────────────────────
stop_services() {
    echo -e "${YELLOW}=== 正在停止所有开发服务 ===${NC}"

    if [ -f "$PID_FILE" ]; then
        while IFS= read -r pid; do
            if kill -0 "$pid" 2>/dev/null; then
                kill "$pid" 2>/dev/null
                echo -e "  ${RED}✗ 已停止进程 PID=$pid${NC}"
            fi
        done < "$PID_FILE"
        rm -f "$PID_FILE"
    fi

    # 兜底：按端口清理
    for port in 3000 3001 8000 8001; do
        pids=$(lsof -ti ":$port" 2>/dev/null || true)
        if [ -n "$pids" ]; then
            echo "$pids" | xargs kill -9 2>/dev/null || true
            echo -e "  ${RED}✗ 端口 $port 已清理${NC}"
        fi
    done

    echo -e "${GREEN}所有服务已停止${NC}"
    echo ""
}

# ── 如果传入 stop 参数，只执行停止 ──────────
if [ "$1" = "stop" ]; then
    stop_services
    exit 0
fi

# ── 启动前清理 ────────────────────────────────
echo ""
echo -e "${CYAN}╔══════════════════════════════════════╗${NC}"
echo -e "${CYAN}║   PaperViz 本地开发环境（测试）       ║${NC}"
echo -e "${CYAN}╚══════════════════════════════════════╝${NC}"
echo ""

# 先停止可能残留的旧进程
stop_services

# ── 防误连生产校验 ────────────────────────────
echo -e "${YELLOW}[1/6] 环境安全检查...${NC}"
cd "$PROJECT_ROOT"
node scripts/check-env.cjs
if [ $? -ne 0 ]; then
    echo -e "${RED}环境检查失败，终止启动${NC}"
    exit 1
fi

# ── 清空 PID 文件 ─────────────────────────────
> "$PID_FILE"

# ── 启动 Redis（如果本地有 Redis 且未运行）───
echo -e "${YELLOW}[2/6] 检查 Redis...${NC}"
if command -v redis-cli &>/dev/null; then
    if redis-cli ping &>/dev/null; then
        echo -e "  ${GREEN}✓ Redis 已运行${NC}"
    else
        echo -e "  ${YELLOW}⚠ Redis 未运行，尝试启动...${NC}"
        if command -v redis-server &>/dev/null; then
            redis-server --daemonize yes
            echo -e "  ${GREEN}✓ Redis 已启动${NC}"
        else
            echo -e "  ${RED}✗ Redis 未安装，翻译服务将不可用${NC}"
        fi
    fi
else
    echo -e "  ${RED}✗ Redis 未安装（brew install redis），翻译服务将不可用${NC}"
fi

# ── 启动翻译服务 (AGPL-3.0 隔离) ──────────────
echo -e "${YELLOW}[3/6] 启动翻译服务（Celery Worker + FastAPI，端口 8001）...${NC}"
TRANS_DIR="$PROJECT_ROOT/translation_service"

if [ -d "$TRANS_DIR" ]; then
    # 检查虚拟环境
    if [ -d "$TRANS_DIR/venv" ]; then
        TRANS_PYTHON="$TRANS_DIR/venv/bin/python"
        TRANS_CELERY="$TRANS_DIR/venv/bin/celery"
        TRANS_UVICORN="$TRANS_DIR/venv/bin/uvicorn"
    else
        TRANS_PYTHON="python3"
        TRANS_CELERY="celery"
        TRANS_UVICORN="uvicorn"
    fi

    # 启动 Celery Worker
    cd "$TRANS_DIR"
    $TRANS_CELERY -A celery_app worker -n translation@%h --loglevel=info > "$LOG_DIR/translation-celery.log" 2>&1 &
    CELERY_PID=$!
    echo "$CELERY_PID" >> "$PID_FILE"
    echo -e "  ${GREEN}✓ Celery Worker 已启动 PID=$CELERY_PID${NC}"
    echo -e "  ${CYAN}  日志: $LOG_DIR/translation-celery.log${NC}"

    # 启动 Translation FastAPI（端口 8001）
    $TRANS_UVICORN main:app --host 0.0.0.0 --port 8001 > "$LOG_DIR/translation-api.log" 2>&1 &
    TRANS_API_PID=$!
    echo "$TRANS_API_PID" >> "$PID_FILE"
    echo -e "  ${GREEN}✓ 翻译 API 已启动 PID=$TRANS_API_PID${NC}"
    echo -e "  ${CYAN}  日志: $LOG_DIR/translation-api.log${NC}"
else
    echo -e "  ${RED}✗ translation_service 目录不存在，跳过${NC}"
fi

# ── 启动 Python 通用后端 (端口 8000) ──────────
echo -e "${YELLOW}[4/6] 启动 Python 通用后端 (端口 8000)...${NC}"
PY_DIR="$PROJECT_ROOT/python_service"

if [ -d "$PY_DIR" ]; then
    if [ -d "$PY_DIR/venv" ]; then
        PY_UVICORN="$PY_DIR/venv/bin/uvicorn"
        PY_CELERY="$PY_DIR/venv/bin/celery"
    else
        PY_UVICORN="uvicorn"
        PY_CELERY="celery"
    fi

    cd "$PY_DIR"
    $PY_UVICORN main:app --host 0.0.0.0 --port 8000 > "$LOG_DIR/python-service.log" 2>&1 &
    PY_PID=$!
    echo "$PY_PID" >> "$PID_FILE"
    echo -e "  ${GREEN}✓ Python 服务已启动 PID=$PY_PID${NC}"
    echo -e "  ${CYAN}  日志: $LOG_DIR/python-service.log${NC}"

    # 启动 Python Celery Worker
    $PY_CELERY -A celery_app worker -Q etl_queue -n python@%h --loglevel=info > "$LOG_DIR/python-celery.log" 2>&1 &
    PY_CELERY_PID=$!
    echo "$PY_CELERY_PID" >> "$PID_FILE"
    echo -e "  ${GREEN}✓ Python Celery Worker 已启动 PID=$PY_CELERY_PID${NC}"
    echo -e "  ${CYAN}  日志: $LOG_DIR/python-celery.log${NC}"
else
    echo -e "  ${RED}✗ python_service 目录不存在，跳过${NC}"
fi

# ── 启动后端 (Next.js, 端口 3001) ────────────
echo -e "${YELLOW}[5/6] 启动后端 API 服务 (端口 3001)...${NC}"
cd "$PROJECT_ROOT/backend"
npm run dev > "$LOG_DIR/backend.log" 2>&1 &
BACKEND_PID=$!
echo "$BACKEND_PID" >> "$PID_FILE"
echo -e "  ${GREEN}✓ 后端已启动 PID=$BACKEND_PID${NC}"
echo -e "  ${CYAN}  日志: $LOG_DIR/backend.log${NC}"

# ── 启动前端 (Vite, 端口 3000) ───────────────
echo -e "${YELLOW}[6/6] 启动前端开发服务器 (端口 3000)...${NC}"
cd "$PROJECT_ROOT"

# 前端启动时跳过 check-env（已经检查过了），直接用 vite
npx vite > "$LOG_DIR/frontend.log" 2>&1 &
FRONTEND_PID=$!
echo "$FRONTEND_PID" >> "$PID_FILE"
echo -e "  ${GREEN}✓ 前端已启动 PID=$FRONTEND_PID${NC}"
echo -e "  ${CYAN}  日志: $LOG_DIR/frontend.log${NC}"

# ── 等待服务就绪 ──────────────────────────────
echo ""
echo -e "${YELLOW}等待服务就绪...${NC}"
sleep 3

# 检查后端
BACKEND_OK=false
for i in $(seq 1 10); do
    if curl -s -o /dev/null -w "" "http://localhost:3001/" 2>/dev/null; then
        BACKEND_OK=true
        break
    fi
    sleep 1
done

# 检查前端
FRONTEND_OK=false
for i in $(seq 1 5); do
    if curl -s -o /dev/null -w "" "http://localhost:3000/" 2>/dev/null; then
        FRONTEND_OK=true
        break
    fi
    sleep 1
done

# 检查翻译服务
TRANS_OK=false
for i in $(seq 1 5); do
    if curl -s -o /dev/null -w "" "http://localhost:8001/health" 2>/dev/null; then
        TRANS_OK=true
        break
    fi
    sleep 1
done

# 检查 Python 服务
PY_OK=false
for i in $(seq 1 5); do
    if curl -s -o /dev/null -w "" "http://localhost:8000/health" 2>/dev/null; then
        PY_OK=true
        break
    fi
    sleep 1
done

# ── 输出启动状态 ──────────────────────────────
echo ""
echo -e "${CYAN}══════════════════════════════════════${NC}"
echo -e "${CYAN}  PaperViz 开发服务状态${NC}"
echo -e "${CYAN}══════════════════════════════════════${NC}"

if [ "$FRONTEND_OK" = true ]; then
    echo -e "  ${GREEN}✓ 前端:      http://localhost:3000${NC}"
else
    echo -e "  ${RED}✗ 前端:      启动中（稍等片刻）${NC}"
fi

if [ "$BACKEND_OK" = true ]; then
    echo -e "  ${GREEN}✓ 后端:      http://localhost:3001${NC}"
else
    echo -e "  ${RED}✗ 后端:      启动中（稍等片刻）${NC}"
fi

if [ "$PY_OK" = true ]; then
    echo -e "  ${GREEN}✓ Python:    http://localhost:8000${NC}"
else
    echo -e "  ${RED}✗ Python:    启动中（稍等片刻）${NC}"
fi

if [ "$TRANS_OK" = true ]; then
    echo -e "  ${GREEN}✓ 翻译服务:  http://localhost:8001${NC}"
else
    echo -e "  ${RED}✗ 翻译服务:  启动中（稍等片刻）${NC}"
fi

echo -e "  ${YELLOW}  环境:      测试（PaperViz_Test）${NC}"
echo ""
echo -e "${CYAN}══════════════════════════════════════${NC}"
echo -e "  停止所有服务：${YELLOW}bash scripts/dev-start.sh stop${NC}"
echo -e "  查看日志："
echo -e "    ${YELLOW}tail -f $LOG_DIR/frontend.log${NC}"
echo -e "    ${YELLOW}tail -f $LOG_DIR/backend.log${NC}"
    echo -e "    ${YELLOW}tail -f $LOG_DIR/python-service.log${NC}"
    echo -e "    ${YELLOW}tail -f $LOG_DIR/python-celery.log${NC}"
    echo -e "    ${YELLOW}tail -f $LOG_DIR/translation-api.log${NC}"
echo -e "    ${YELLOW}tail -f $LOG_DIR/translation-celery.log${NC}"
echo -e "${CYAN}══════════════════════════════════════${NC}"
echo ""

# ── 保持前台运行，监控进程 ────────────────────
echo -e "${GREEN}按 Ctrl+C 停止所有服务${NC}"
echo ""

# 优雅退出：Ctrl+C 时自动清理所有子进程
cleanup() {
    echo ""
    echo -e "${YELLOW}正在关闭所有服务...${NC}"
    stop_services
    exit 0
}
trap cleanup SIGINT SIGTERM

# 等待任意子进程退出
while true; do
    # 检查关键进程是否还活着
    if ! kill -0 "$BACKEND_PID" 2>/dev/null; then
        echo -e "${RED}⚠ 后端进程已退出，查看日志: tail $LOG_DIR/backend.log${NC}"
    fi
    if ! kill -0 "$FRONTEND_PID" 2>/dev/null; then
        echo -e "${RED}⚠ 前端进程已退出，查看日志: tail $LOG_DIR/frontend.log${NC}"
    fi
    if [ -n "${TRANS_API_PID:-}" ] && ! kill -0 "$TRANS_API_PID" 2>/dev/null; then
        echo -e "${RED}⚠ 翻译 API 已退出，查看日志: tail $LOG_DIR/translation-api.log${NC}"
    fi
    if [ -n "${CELERY_PID:-}" ] && ! kill -0 "$CELERY_PID" 2>/dev/null; then
        echo -e "${RED}⚠ Celery Worker 已退出，查看日志: tail $LOG_DIR/translation-celery.log${NC}"
    fi
    if [ -n "${PY_CELERY_PID:-}" ] && ! kill -0 "$PY_CELERY_PID" 2>/dev/null; then
        echo -e "${RED}⚠ Python Celery Worker 已退出，查看日志: tail $LOG_DIR/python-celery.log${NC}"
    fi
    sleep 5
done
