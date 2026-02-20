"""
Cloudflare R2 (S3 兼容) 存储助手。

提供 Celery 翻译任务使用的下载/上传功能。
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

logger = logging.getLogger("translation_service.r2_storage")


def _get_s3_client():
    """创建指向 Cloudflare R2 的 boto3 S3 客户端。"""
    return boto3.client(
        "s3",
        endpoint_url=f"https://{R2_ACCOUNT_ID}.r2.cloudflarestorage.com",
        aws_access_key_id=R2_ACCESS_KEY_ID,
        aws_secret_access_key=R2_SECRET_ACCESS_KEY,
        region_name="auto",
    )


def download_pdf(file_url: str) -> bytes:
    """
    从 R2（或任意公网 URL）下载 PDF。

    解析顺序:
    1. 直接 HTTP URL（如果 file_url 以 http 开头）
    2. R2 公网 URL + 相对 key
    3. R2 S3 API + 相对 key
    """
    # ── 1. 直接 URL ─────────────────────────────────
    if file_url.startswith("http"):
        try:
            resp = httpx.get(file_url, timeout=60.0, follow_redirects=True)
            if resp.status_code == 200 and len(resp.content) > 0:
                logger.info(f"Downloaded PDF via URL: {len(resp.content)} bytes")
                return resp.content
        except Exception as e:
            logger.warning(f"Direct URL download failed: {e}")

    # ── 2. R2 公网 URL ─────────────────────────────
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

    # ── 3. R2 S3 API ─────────────────────────────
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
    上传 PDF 到 R2。

    返回已上传文件的公网 URL。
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

def upload_bytes(data: bytes, key: str, content_type: str = "application/octet-stream") -> str:
    """
    通用二进制数据上传。
    """
    try:
        s3 = _get_s3_client()
        s3.put_object(
            Bucket=R2_BUCKET_NAME,
            Key=key,
            Body=data,
            ContentType=content_type,
        )
        url = f"{R2_PUBLIC_URL.rstrip('/')}/{key}" if R2_PUBLIC_URL else key
        logger.info(f"Uploaded bytes to R2: {key} ({len(data)} bytes)")
        return url
    except Exception as e:
        raise StorageError(f"Failed to upload bytes to R2: {e}")

