from celery_app import celery_app
from etl.pipeline import run_etl_pipeline

@celery_app.task(name="process_paper_etl", bind=True, max_retries=3)
def process_paper_etl(self, paper_id: str, user_id: str, file_url: str, task_id: str):
    try:
        run_etl_pipeline(paper_id, user_id, file_url, task_id)
    except Exception as exc:
        # 重试策略
        self.retry(exc=exc, countdown=60)
