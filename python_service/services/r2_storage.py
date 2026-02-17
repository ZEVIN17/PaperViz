"""
Cloudflare R2 (S3-Compatible) storage helper.

Provides download / upload functions used by the Celery translation task.
"""

import logging

import boto3
import httpx

from config import (
    R2_ACCOUNT_ID,
    R2_ACCESS_KEY_ID,
    R2_SECRET_ACCESS_KEY,
    R2_BUCKET_NAME,
    R2_PUBLIC_URL,
)
from exceptions import StorageError

logger = logging.getLogger("paperviz.r2_storage")


def _get_s3_client():
    """Create a boto3 S3 client pointing at Cloudflare R2."""
    return boto3.client(
        "s3",
        endpoint_url=f"https://{R2_ACCOUNT_ID}.r2.cloudflarestorage.com",
        aws_access_key_id=R2_ACCESS_KEY_ID,
        aws_secret_access_key=R2_SECRET_ACCESS_KEY,
        region_name="auto",
    )


def download_pdf(file_url: str) -> bytes:
    """
    Download a PDF from R2 (or any public URL).

    Resolution order:
    1. Direct HTTP URL (if file_url starts with http)
    2. R2 public URL + relative key
    3. R2 S3 API + relative key
    """
    # ── 1. Direct URL ─────────────────────────────────
    if file_url.startswith("http"):
        try:
            resp = httpx.get(file_url, timeout=60.0, follow_redirects=True)
            if resp.status_code == 200 and len(resp.content) > 0:
                logger.info(f"Downloaded PDF via URL: {len(resp.content)} bytes")
                return resp.content
        except Exception as e:
            logger.warning(f"Direct URL download failed: {e}")

    # ── 2. R2 public URL ─────────────────────────────
    r2_key = file_url.lstrip("/")
    if R2_PUBLIC_URL and r2_key:
        public_url = f"{R2_PUBLIC_URL.rstrip('/')}/{r2_key}"
        try:
            resp = httpx.get(public_url, timeout=60.0, follow_redirects=True)
            if resp.status_code == 200 and len(resp.content) > 0:
                logger.info(
                    f"Downloaded PDF via R2 public URL: {len(resp.content)} bytes"
                )
                return resp.content
        except Exception as e:
            logger.warning(f"R2 public URL download failed: {e}")

    # ── 3. R2 S3 API ─────────────────────────────────
    if R2_ACCESS_KEY_ID and r2_key:
        try:
            s3 = _get_s3_client()
            obj = s3.get_object(Bucket=R2_BUCKET_NAME, Key=r2_key)
            data = obj["Body"].read()
            logger.info(f"Downloaded PDF via R2 S3 API: {len(data)} bytes")
            return data
        except Exception as e:
            logger.warning(f"R2 S3 API download failed: {e}")

    raise StorageError(f"Cannot download PDF from: {file_url}")


def upload_pdf(pdf_bytes: bytes, key: str) -> str:
    """
    Upload a PDF to R2.

    Returns the public URL of the uploaded file.
    """
    try:
        s3 = _get_s3_client()
        s3.put_object(
            Bucket=R2_BUCKET_NAME,
            Key=key,
            Body=pdf_bytes,
            ContentType="application/pdf",
        )
        url = f"{R2_PUBLIC_URL.rstrip('/')}/{key}" if R2_PUBLIC_URL else key
        logger.info(f"Uploaded PDF to R2: {key} ({len(pdf_bytes)} bytes)")
        return url
    except Exception as e:
        raise StorageError(f"Failed to upload to R2: {e}")
