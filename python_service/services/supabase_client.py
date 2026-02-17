"""
Supabase REST API client for managing translation records.

Uses the PostgREST API exposed by Supabase — all calls are synchronous
(suitable for Celery worker context).
"""

import logging
from datetime import datetime, timezone
from typing import Optional

import httpx

from config import SUPABASE_URL, SUPABASE_KEY

logger = logging.getLogger("paperviz.supabase")

# Map internal status names to values accepted by the DB CHECK constraint.
# After migration 007 is applied, this mapping can be simplified to identity.
# Current allowed: pending, extracting, translating, completed, failed
_STATUS_MAP = {
    "queued": "pending",
    "downloading": "extracting",
    "translating": "translating",
    "uploading": "translating",
    "completed": "completed",
    "failed": "failed",
    "cancelled": "failed",
}


def _map_status(data: dict) -> dict:
    """Remap 'status' to a DB-safe value if needed."""
    if "status" in data:
        raw = data["status"]
        mapped = _STATUS_MAP.get(raw, raw)
        if mapped != raw:
            logger.debug(f"Status mapped: {raw} -> {mapped}")
        data["status"] = mapped
    return data


def _headers() -> dict:
    """Standard Supabase request headers."""
    return {
        "apikey": SUPABASE_KEY,
        "Authorization": f"Bearer {SUPABASE_KEY}",
        "Content-Type": "application/json",
        "Prefer": "return=minimal",
    }


def upsert_translation(paper_id: str, data: dict) -> None:
    """
    Create or update a row in ``paper_translations``.

    Automatically sets ``paper_id`` and ``updated_at`` on every call.
    """
    data["paper_id"] = paper_id
    data["updated_at"] = datetime.now(timezone.utc).isoformat()
    data = _map_status(data)

    with httpx.Client(timeout=15.0) as client:
        resp = client.get(
            f"{SUPABASE_URL}/rest/v1/paper_translations"
            f"?paper_id=eq.{paper_id}&select=id",
            headers=_headers(),
        )
        exists = resp.status_code == 200 and resp.json()

        if exists:
            resp = client.patch(
                f"{SUPABASE_URL}/rest/v1/paper_translations"
                f"?paper_id=eq.{paper_id}",
                headers=_headers(),
                json=data,
            )
        else:
            data.setdefault("status", "pending")
            data.setdefault("progress_percent", 0)
            data.setdefault("progress_current", 0)
            data.setdefault("progress_total", 0)
            data.setdefault("retry_count", 0)
            data.setdefault("total_paragraphs", 0)
            data.setdefault("translated_count", 0)
            resp = client.post(
                f"{SUPABASE_URL}/rest/v1/paper_translations",
                headers=_headers(),
                json=data,
            )

        if resp.status_code not in (200, 201, 204):
            logger.error(
                f"[{paper_id}] Supabase upsert failed: "
                f"{resp.status_code} {resp.text[:300]}"
            )


def get_translation(paper_id: str) -> Optional[dict]:
    """Fetch the translation record for a given paper."""
    with httpx.Client(timeout=15.0) as client:
        resp = client.get(
            f"{SUPABASE_URL}/rest/v1/paper_translations"
            f"?paper_id=eq.{paper_id}&select=*",
            headers=_headers(),
        )
        if resp.status_code != 200:
            return None
        rows = resp.json()
        return rows[0] if rows else None


def mark_failed(paper_id: str, error_message: str) -> None:
    """Convenience: mark a translation as ``failed``."""
    upsert_translation(paper_id, {
        "status": "failed",
        "error_message": error_message[:1000],
    })


def mark_cancelled(paper_id: str) -> None:
    """Convenience: mark a translation as ``cancelled``."""
    upsert_translation(paper_id, {
        "status": "cancelled",
        "error_message": None,
    })
