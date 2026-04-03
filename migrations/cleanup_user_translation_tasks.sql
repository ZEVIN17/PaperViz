-- ============================================
-- PaperViz 清理用户翻译任务残留数据
-- ============================================
-- 
-- 用途：解决用户看到"达到并发上限"的问题
-- 
-- 功能：
-- 1. 将指定用户所有 pending/queued/translating 状态的翻译任务标记为 failed
-- 2. 重置 user_usage_monthly 表中的 translate_running_tasks 为 0
--
-- 使用方法：
-- 1. 在 Supabase Dashboard -> SQL Editor 中执行此脚本
-- 2. 将下面的 'YOUR_USER_ID' 替换为你要清理的用户的 UUID
-- 
-- ============================================

-- ============================================
-- ⚠️ 配置：请替换为你的用户 ID
-- ============================================
-- 你的用户 ID 可以在 Supabase Dashboard -> Authentication -> Users 中找到
-- 或者查看 papers 表中你的论文的 user_id 字段
-- ============================================

DO $$
DECLARE
    target_user_id UUID := 'YOUR_USER_ID';  -- ⚠️ 请替换为你的用户 UUID
    current_year INTEGER := EXTRACT(YEAR FROM CURRENT_DATE);
    current_month INTEGER := EXTRACT(MONTH FROM CURRENT_DATE);
    paper_ids UUID[];
    pending_count INTEGER := 0;
    reset_count INTEGER := 0;
BEGIN
    -- 检查是否已设置用户 ID
    IF target_user_id = '00000000-0000-0000-0000-000000000000'::UUID THEN
        RAISE NOTICE '⚠️ 请先设置 target_user_id 变量！';
        RETURN;
    END IF;

    RAISE NOTICE '═══════════════════════════════════════════════════';
    RAISE NOTICE '  PaperViz 翻译任务清理工具';
    RAISE NOTICE '═══════════════════════════════════════════════════';
    RAISE NOTICE '📋 用户 ID: %', target_user_id;
    RAISE NOTICE '📅 当前月份: %-%', current_year, current_month;
    RAISE NOTICE '';

    -- ============================================
    -- 第1步：查询用户所有论文
    -- ============================================
    RAISE NOTICE '🔍 第1步：查询用户论文...';
    
    SELECT ARRAY_AGG(id) INTO paper_ids
    FROM papers
    WHERE user_id = target_user_id;

    IF paper_ids IS NULL OR array_length(paper_ids, 1) = 0 THEN
        RAISE NOTICE '   ⚠️ 该用户没有任何论文';
        paper_ids := ARRAY[]::UUID[];
    ELSE
        RAISE NOTICE '   找到 % 篇论文', array_length(paper_ids, 1);
    END IF;

    -- ============================================
    -- 第2步：查询正在进行的翻译任务
    -- ============================================
    RAISE NOTICE '';
    RAISE NOTICE '🔍 第2步：查询正在进行的翻译任务...';

    IF array_length(paper_ids, 1) > 0 THEN
        SELECT COUNT(*) INTO pending_count
        FROM paper_translations
        WHERE paper_id = ANY(paper_ids)
          AND status IN ('pending', 'queued', 'downloading', 'translating', 'uploading');

        RAISE NOTICE '   找到 % 个正在进行的翻译任务', pending_count;

        IF pending_count > 0 THEN
            -- ============================================
            -- 第3步：显示待清理的任务
            -- ============================================
            RAISE NOTICE '';
            RAISE NOTICE '🔍 待清理的任务列表:';
            FOR EACH paper_ids IN (
                SELECT pt.paper_id, pt.status, pt.celery_task_id, p.filename
                FROM paper_translations pt
                LEFT JOIN papers p ON p.id = pt.paper_id
                WHERE pt.paper_id = ANY(paper_ids)
                  AND pt.status IN ('pending', 'queued', 'downloading', 'translating', 'uploading')
            ) LOOP
                RAISE NOTICE '   - % (状态: %)', paper_ids.filename, paper_ids.status;
            END LOOP;

            -- ============================================
            -- 第4步：标记为失败
            -- ============================================
            RAISE NOTICE '';
            RAISE NOTICE '🔧 第4步：标记为失败...';

            UPDATE paper_translations
            SET 
                status = 'failed',
                error_message = '系统重置：用户手动清理残留任务',
                updated_at = NOW()
            WHERE paper_id = ANY(paper_ids)
              AND status IN ('pending', 'queued', 'downloading', 'translating', 'uploading');

            GET DIAGNOSTICS reset_count = ROW_COUNT;
            RAISE NOTICE '   ✅ 已将 % 个任务标记为 failed', reset_count;
        ELSE
            RAISE NOTICE '   ℹ️ 没有正在进行的翻译任务';
        END IF;
    ELSE
        RAISE NOTICE '   ℹ️ 无论文，跳过翻译任务查询';
    END IF;

    -- ============================================
    -- 第5步：重置并发计数
    -- ============================================
    RAISE NOTICE '';
    RAISE NOTICE '🔧 第5步：重置并发任务计数...';

    UPDATE user_usage_monthly
    SET 
        translate_running_tasks = 0,
        updated_at = NOW()
    WHERE user_id = target_user_id
      AND stat_year = current_year
      AND stat_month = current_month
      AND translate_running_tasks > 0;

    GET DIAGNOSTICS reset_count = ROW_COUNT;
    
    IF reset_count > 0 THEN
        RAISE NOTICE '   ✅ 已将 translate_running_tasks 重置为 0';
    ELSE
        -- 检查是否有记录
        IF EXISTS (
            SELECT 1 FROM user_usage_monthly 
            WHERE user_id = target_user_id 
              AND stat_year = current_year 
              AND stat_month = current_month
        ) THEN
            RAISE NOTICE '   ℹ️ 并发计数已经是 0，无需重置';
        ELSE
            -- 创建新记录
            RAISE NOTICE '   ℹ️ 用户当月无用量记录，创建新记录...';
            INSERT INTO user_usage_monthly (
                user_id, stat_year, stat_month,
                project_current_count, paper_current_count, storage_used_mb,
                translate_papers_used, translate_pages_used, translate_running_tasks,
                chat_tokens_used, ocr_pages_used, cost_total_monthly
            ) VALUES (
                target_user_id, current_year, current_month,
                0, 0, 0,
                0, 0, 0,
                0, 0, 0
            );
            RAISE NOTICE '   ✅ 已创建新的用量记录，translate_running_tasks = 0';
        END IF;
    END IF;

    -- ============================================
    -- 第6步：验证清理结果
    -- ============================================
    RAISE NOTICE '';
    RAISE NOTICE '🔍 第6步：验证清理结果...';

    SELECT translate_running_tasks INTO reset_count
    FROM user_usage_monthly
    WHERE user_id = target_user_id
      AND stat_year = current_year
      AND stat_month = current_month;

    IF reset_count IS NULL THEN
        reset_count := 0;
    END IF;

    RAISE NOTICE '   验证结果: translate_running_tasks = %', reset_count;
    
    IF reset_count = 0 THEN
        RAISE NOTICE '   ✅ 清理成功！可以正常发起新的翻译任务';
    ELSE
        RAISE NOTICE '   ⚠️ 警告: 计数仍不为 0，请检查';
    END IF;

    RAISE NOTICE '';
    RAISE NOTICE '═══════════════════════════════════════════════════';
    RAISE NOTICE '  ✅ 清理完成！';
    RAISE NOTICE '═══════════════════════════════════════════════════';

END $$;
