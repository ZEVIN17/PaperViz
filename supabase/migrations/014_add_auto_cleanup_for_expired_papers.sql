-- ============================================
-- PaperViz 自动清理功能
-- 功能：支持两种清理方式
-- 1. 数据库定时任务（pg_cron）- 清理数据库记录
-- 2. 后端 API (/api/papers/cleanup) - 完整清理（R2文件+数据库）
-- 创建时间: 2026-02-23
-- ============================================

-- 1. 创建日志表记录清理历史
-- ============================================
CREATE TABLE IF NOT EXISTS cleanup_logs (
    id BIGSERIAL PRIMARY KEY,
    cleanup_type VARCHAR(50) NOT NULL,  -- 'expired_papers', 'orphan_files'
    records_deleted INTEGER DEFAULT 0,
    executed_at TIMESTAMPTZ DEFAULT NOW(),
    details JSONB
);

-- 2. 创建数据库端清理函数（仅清理数据库记录，不处理 R2 文件）
-- R2 文件由后端 API 清理或依赖 R2 生命周期策略
-- ============================================
CREATE OR REPLACE FUNCTION cleanup_expired_papers_db()
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
    deleted_count INTEGER;
    cutoff_time TIMESTAMPTZ;
BEGIN
    -- 计算7天前的时间戳
    cutoff_time := NOW() - INTERVAL '7 days';

    -- 获取删除前的数量
    SELECT COUNT(*) INTO deleted_count
    FROM papers
    WHERE deleted_at IS NOT NULL
      AND deleted_at < cutoff_time;

    -- 执行删除（关联表通过 CASCADE 自动删除）
    DELETE FROM papers
    WHERE deleted_at IS NOT NULL
      AND deleted_at < cutoff_time;

    -- 记录日志
    INSERT INTO cleanup_logs (cleanup_type, records_deleted, details)
    VALUES (
        'expired_papers_db',
        COALESCE(deleted_count, 0),
        jsonb_build_object(
            'threshold_days', 7,
            'cutoff_time', cutoff_time,
            'note', '仅清理数据库记录，不处理 R2 文件'
        )
    );

    RAISE NOTICE '数据库清理完成：删除了 % 条超过7天的论文记录', COALESCE(deleted_count, 0);
END;
$$;

-- 3. 启用 pg_cron 扩展（可选，需要 Supabase 启用该扩展）
-- 注意：如果 Supabase 没有启用 pg_cron，可以忽略这部分
-- 可以在 Supabase Dashboard 中手动启用或使用其他定时服务
-- ============================================
-- CREATE EXTENSION IF NOT EXISTS pg_cron;

-- 4. 创建定时任务：每天凌晨3点执行数据库清理
-- 如果 pg_cron 不可用，此语句会失败但不影响其他功能
-- ============================================
-- 取消之前的定时任务（如果存在）
-- SELECT cron.unschedule('cleanup-expired-papers');

-- 设置新的定时任务（每天 3:00 UTC 执行）
-- 注意：需要 Supabase 启用 pg_cron 扩展
-- SELECT cron.schedule(
--     'cleanup-expired-papers',
--     '0 3 * * *',
--     'SELECT cleanup_expired_papers_db();'
-- );

-- 5. 推荐：使用外部定时服务调用后端 API
-- 
-- 方案 A: Vercel Cron (在 vercel.json 中配置)
-- {
--   "crons": [
--     {
--       "path": "/api/papers/cleanup",
--       "schedule": "0 3 * * *"
--     }
--   ]
-- }
--
-- 方案 B: GitHub Actions (在 .github/workflows/cleanup.yml 中配置)
-- 每天 UTC 3:00 调用清理 API
--
-- 方案 C: Supabase Edge Functions + pg_cron
-- 在 Edge Function 中调用 cleanup API
--
-- 6. R2 文件清理建议
-- ============================================
-- 建议在 Cloudflare R2 控制台配置生命周期规则：
-- - 前缀: papers/
-- - 保留期限: 7天
-- - 操作: 删除对象
-- 这样可以确保 R2 文件在7天后自动删除，即使数据库清理失败
