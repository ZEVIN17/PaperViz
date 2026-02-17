#!/bin/bash
# Start Celery worker in background, then FastAPI in foreground.
# If either process dies the container exits.

echo "Starting Celery worker …"
celery -A celery_app worker \
    --loglevel=info \
    --concurrency=2 &
CELERY_PID=$!

echo "Starting FastAPI server …"
uvicorn main:app --host 0.0.0.0 --port 8000 &
UVICORN_PID=$!

# Wait for either process to exit
wait -n $CELERY_PID $UVICORN_PID
EXIT_CODE=$?

echo "Process exited with code $EXIT_CODE — shutting down …"
kill $CELERY_PID $UVICORN_PID 2>/dev/null
exit $EXIT_CODE
