-- ============================================
-- PaperViz 标准版额度调整 - Migration 020
-- 将 Standard 版本的全文精翻额度从 10 篇/月调整为 5 篇/月
-- ============================================

-- 更新 standard 版本的翻译论文篇数限额 (从 10 改为 5)
UPDATE quota_configs 
SET 
    translate_max_papers_monthly = 5,
    updated_at = NOW()
WHERE tier_code = 'standard';

-- 验证更新结果
SELECT 
    tier_code, 
    tier_name, 
    translate_max_papers_monthly,
    translate_max_pages_monthly,
    chat_max_tokens_monthly
FROM quota_configs
ORDER BY 
    CASE tier_code 
        WHEN 'standard' THEN 1 
        WHEN 'pro' THEN 2 
        WHEN 'ultra' THEN 3 
        WHEN 'ultimate' THEN 4 
    END;

SELECT '✅ Standard 版本翻译额度调整完成！' AS status;
