"""
Pydantic models for the translation API.
"""

import uuid
from typing import Literal, Optional

from pydantic import BaseModel, field_validator


class TranslateRequest(BaseModel):
    """Request body for POST /translate"""
    paper_id: str
    file_url: str
    mode: Literal["mono", "dual"] = "dual"
    engine: str = "pdf2zh"

    @field_validator("paper_id")
    @classmethod
    def validate_paper_id(cls, v: str) -> str:
        try:
            uuid.UUID(v)
        except ValueError:
            raise ValueError("paper_id must be a valid UUID")
        return v


class TranslateResponse(BaseModel):
    """Response for POST /translate"""
    success: bool
    celery_task_id: Optional[str] = None
    paper_id: str
    message: str


class TranslationStatusResponse(BaseModel):
    """Response for GET /translate/status/{paper_id}"""
    paper_id: str
    status: str
    translation_mode: Optional[str] = None
    progress_percent: int = 0
    progress_current: int = 0
    progress_total: int = 0
    translated_pdf_url: Optional[str] = None
    error_message: Optional[str] = None
    celery_task_id: Optional[str] = None
    translate_engine: Optional[str] = None
    retry_count: int = 0
    started_at: Optional[str] = None
    completed_at: Optional[str] = None


class CancelResponse(BaseModel):
    """Response for POST /translate/cancel/{paper_id}"""
    success: bool
    message: str
