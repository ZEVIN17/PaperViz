#!/bin/bash
# Start Celery worker in background, then FastAPI in foreground.
# If either process dies the container exits.

# 若存在 venv 则优先使用，便于本地开发
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ -d "$SCRIPT_DIR/venv/bin" ]; then
    export PATH="$SCRIPT_DIR/venv/bin:$PATH"
fi

echo "Starting Celery worker …"
celery -A celery_app worker \
    --loglevel=info \
    --concurrency=2 &
CELERY_PID=$!

echo "Starting FastAPI server …"
uvicorn main:app --host 0.0.0.0 --port 8000 &
UVICORN_PID=$!

# Wait for either process to exit (portable: works on macOS bash 3.x and Linux)
while true; do
    if ! kill -0 $CELERY_PID 2>/dev/null; then
        wait $CELERY_PID 2>/dev/null
        EXIT_CODE=$?
        echo "Celery exited — shutting down …"
        kill $UVICORN_PID 2>/dev/null
        exit ${EXIT_CODE:-1}
    fi
    if ! kill -0 $UVICORN_PID 2>/dev/null; then
        wait $UVICORN_PID 2>/dev/null
        EXIT_CODE=$?
        echo "Uvicorn exited — shutting down …"
        kill $CELERY_PID 2>/dev/null
        exit ${EXIT_CODE:-1}
    fi
    sleep 1
done
