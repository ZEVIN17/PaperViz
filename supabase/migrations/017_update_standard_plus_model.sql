-- 更新 standard 版本的 chat_allow_plus_model 为 true
UPDATE quota_configs 
SET chat_allow_plus_model = true, updated_at = NOW() 
WHERE tier_code = 'standard';

-- 查看更新结果
SELECT tier_code, tier_name, chat_allow_plus_model FROM quota_configs;
