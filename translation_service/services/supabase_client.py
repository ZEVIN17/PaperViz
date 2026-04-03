"""
Supabase REST API 客户端 — 管理翻译记录。

使用 Supabase 提供的 PostgREST API — 所有调用为同步
（适用于 Celery Worker 上下文）。
"""

import logging
from datetime import datetime, timezone
from typing import Optional

import httpx

from config import SUPABASE_URL, SUPABASE_KEY

logger = logging.getLogger("translation_service.supabase")

# 内部状态名称到数据库 CHECK 约束允许值的映射
# 当前数据库允许: pending, extracting, translating, completed, failed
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
    """将 'status' 映射为数据库安全值。"""
    if "status" in data:
        raw = data["status"]
        mapped = _STATUS_MAP.get(raw, raw)
        if mapped != raw:
            logger.debug(f"Status mapped: {raw} -> {mapped}")
        data["status"] = mapped
    return data


def _headers() -> dict:
    """标准 Supabase 请求头。"""
    return {
        "apikey": SUPABASE_KEY,
        "Authorization": f"Bearer {SUPABASE_KEY}",
        "Content-Type": "application/json",
        "Prefer": "return=minimal",
    }


def upsert_translation(paper_id: str, data: dict) -> None:
    """
    创建或更新 ``paper_translations`` 表中的记录。

    每次调用自动设置 ``paper_id`` 和 ``updated_at``。
    使用查询优先策略确保 INSERT 和 UPDATE 都能正确处理。
    """
    data["paper_id"] = paper_id
    data["updated_at"] = datetime.now(timezone.utc).isoformat()
    data = _map_status(data)

    with httpx.Client(timeout=15.0) as client:
        # Step 1: 先查询记录是否存在
        check_resp = client.get(
            f"{SUPABASE_URL}/rest/v1/paper_translations"
            f"?paper_id=eq.{paper_id}&select=id",
            headers={**_headers(), "Prefer": "count=none"},
        )

        record_exists = (
            check_resp.status_code == 200
            and check_resp.json() != []
        )

        # Step 2: 存在则 UPDATE，不存在则 INSERT
        if record_exists:
            resp = client.patch(
                f"{SUPABASE_URL}/rest/v1/paper_translations"
                f"?paper_id=eq.{paper_id}",
                headers={
                    **_headers(),
                    "Prefer": "return=minimal",
                },
                json=data,
            )
            if resp.status_code not in (200, 204):
                logger.warning(
                    f"[{paper_id}] Supabase PATCH failed: "
                    f"{resp.status_code} {resp.text[:200]}"
                )
        else:
            resp = client.post(
                f"{SUPABASE_URL}/rest/v1/paper_translations",
                headers={
                    **_headers(),
                    "Prefer": "return=minimal",
                },
                json=data,
            )
            if resp.status_code not in (200, 201, 204):
                logger.warning(
                    f"[{paper_id}] Supabase INSERT failed: "
                    f"{resp.status_code} {resp.text[:200]}"
                )


def get_translation(paper_id: str) -> Optional[dict]:
    """获取指定论文的翻译记录。"""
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
    """便捷方法：将翻译标记为 ``failed``。"""
    upsert_translation(paper_id, {
        "status": "failed",
        "error_message": error_message[:1000],
    })


def mark_cancelled(paper_id: str) -> None:
    """便捷方法：将翻译标记为 ``cancelled``。"""
    upsert_translation(paper_id, {
        "status": "cancelled",
        "error_message": None,
    })


def decrement_running_task(paper_id: str) -> None:
    """
    递减 translate_running_tasks 计数器。

    任务正常结束（completed）或失败（failed）时调用，
    确保用户可以发起新的翻译任务。

    工作流程：先从 paper_translations 获取 user_id（如有），
    若无则从 papers 表查询，最后更新 user_usage_monthly。
    """
    headers = {
        "apikey": SUPABASE_KEY,
        "Authorization": f"Bearer {SUPABASE_KEY}",
        "Content-Type": "application/json",
        "Prefer": "return=minimal",
    }

    user_id = None

    # Step 1: 尝试从 paper_translations 获取 user_id
    with httpx.Client(timeout=15.0) as client:
        resp = client.get(
            f"{SUPABASE_URL}/rest/v1/paper_translations"
            f"?paper_id=eq.{paper_id}&select=user_id",
            headers=headers,
        )
        if resp.status_code == 200:
            rows = resp.json()
            if rows and rows[0].get("user_id"):
                user_id = rows[0]["user_id"]

        # Step 2: 若 paper_translations 无 user_id，从 papers 表查询
        if not user_id:
            resp2 = client.get(
                f"{SUPABASE_URL}/rest/v1/papers"
                f"?id=eq.{paper_id}&select=user_id",
                headers=headers,
            )
            if resp2.status_code == 200:
                rows2 = resp2.json()
                if rows2 and rows2[0].get("user_id"):
                    user_id = rows2[0]["user_id"]

        if not user_id:
            logger.warning(f"[{paper_id}] 无法获取 user_id，跳过递减运行任务数")
            return

    # Step 3: 通过 Supabase RPC 安全地递减（原子操作，防止负数）
    with httpx.Client(timeout=15.0) as client:
        try:
            resp = client.post(
                f"{SUPABASE_URL}/rest/v1/rpc/decrement_running_translation_task",
                headers={**headers, "Content-Type": "application/json"},
                json={"p_user_id": user_id},
            )
            if resp.status_code in (200, 201, 204):
                logger.info(
                    f"[{paper_id}] 已递减用户 {user_id[:8]}... 运行任务数（RPC）"
                )
                return
            else:
                logger.debug(
                    f"[{paper_id}] RPC 返回 {resp.status_code}: {resp.text[:100]}"
                )
        except Exception as e:
            logger.debug(f"[{paper_id}] RPC 调用失败: {e}")

        # Step 4: 兜底 — 尝试 SELECT + UPDATE 方式递减（分两步）
        year = datetime.now(timezone.utc).year
        month = datetime.now(timezone.utc).month

        # 先读取当前值
        get_resp = client.get(
            f"{SUPABASE_URL}/rest/v1/user_usage_monthly"
            f"?user_id=eq.{user_id}"
            f"&stat_year=eq.{year}"
            f"&stat_month=eq.{month}"
            f"&select=translate_running_tasks",
            headers=headers,
        )
        if get_resp.status_code == 200:
            rows = get_resp.json()
            if rows and rows[0].get("translate_running_tasks", 0) > 0:
                new_val = rows[0]["translate_running_tasks"] - 1
                upd_resp = client.patch(
                    f"{SUPABASE_URL}/rest/v1/user_usage_monthly"
                    f"?user_id=eq.{user_id}"
                    f"&stat_year=eq.{year}"
                    f"&stat_month=eq.{month}",
                    headers={**headers, "Prefer": "return=minimal"},
                    json={"translate_running_tasks": new_val},
                )
                if upd_resp.status_code in (200, 204):
                    logger.info(
                        f"[{paper_id}] 已递减用户 {user_id[:8]}... 运行任务数 "
                        f"({rows[0]['translate_running_tasks']} -> {new_val})"
                    )
                else:
                    logger.warning(
                        f"[{paper_id}] UPDATE 失败: "
                        f"{upd_resp.status_code} {upd_resp.text[:100]}"
                    )
            else:
                logger.debug(
                    f"[{paper_id}] 运行任务数已为 0，无需递减"
                )
