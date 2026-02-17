"""
Celery application configuration.

This module is imported by both the FastAPI web process (to submit tasks)
and the Celery worker process (to execute tasks).

Start worker:
    celery -A celery_app worker --loglevel=info --concurrency=2
"""

from celery import Celery
from config import CELERY_BROKER_URL, CELERY_RESULT_BACKEND

celery_app = Celery(
    "paperviz",
    broker=CELERY_BROKER_URL,
    backend=CELERY_RESULT_BACKEND,
    include=["tasks.translate"],
)

celery_app.conf.update(
    # Pool: solo avoids daemon workers; pdf2zh_next spawns subprocess for translation
    worker_pool="solo",

    # Serialization
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",

    # Timezone
    timezone="UTC",
    enable_utc=True,

    # Reliability
    task_track_started=True,
    task_acks_late=True,
    worker_prefetch_multiplier=1,
    task_reject_on_worker_lost=True,

    # Timeouts (seconds)
    task_soft_time_limit=1800,   # 30 min soft
    task_time_limit=2100,        # 35 min hard

    # Broker
    broker_connection_retry_on_startup=True,

    # Result expiry
    result_expires=86400,        # 24 hours
)
