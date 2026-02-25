-- ============================================
-- PaperViz Token 限额修正 - Migration 019
-- 修复 Ultra 版本 token 限额显示问题
-- 正确配额：
-- Standard: 25万 (250,000) Token/月
-- Pro: 150万 (1,500,000) Token/月
-- Ultra: 200万 (2,000,000) Token/月
-- ============================================

-- 更新 standard 版本的 token 限额 (25万)
UPDATE quota_configs 
SET 
    chat_max_tokens_monthly = 250000,
    translate_max_pages_monthly = 150,
    translate_max_papers_monthly = 5,
    updated_at = NOW()
WHERE tier_code = 'standard';

-- 更新 pro 版本的 token 限额 (150万)
UPDATE quota_configs 
SET 
    chat_max_tokens_monthly = 1500000,
    translate_max_pages_monthly = 750,
    translate_max_papers_monthly = 25,
    storage_max_capacity_mb = 1024,
    updated_at = NOW()
WHERE tier_code = 'pro';

-- 更新 ultra 版本的 token 限额 (200万)
UPDATE quota_configs 
SET 
    chat_max_tokens_monthly = 2000000,
    translate_max_pages_monthly = 2500,
    translate_max_papers_monthly = 50,
    storage_max_capacity_mb = 10240,
    updated_at = NOW()
WHERE tier_code = 'ultra';

-- 验证更新结果
SELECT 
    tier_code, 
    tier_name, 
    chat_max_tokens_monthly,
    translate_max_papers_monthly,
    translate_max_pages_monthly,
    storage_max_capacity_mb
FROM quota_configs
ORDER BY 
    CASE tier_code 
        WHEN 'standard' THEN 1 
        WHEN 'pro' THEN 2 
        WHEN 'ultra' THEN 3 
        WHEN 'ultimate' THEN 4 
    END;

SELECT '✅ Token 限额修正完成！' AS status;
