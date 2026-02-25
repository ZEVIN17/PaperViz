-- 更新用户层级配置：调整各层级的并发翻译任务数
-- standard: 2, pro: 3, ultra: 4, ultimate: 5

UPDATE quota_configs SET translate_max_concurrent_tasks = 2, updated_at = NOW() WHERE tier_code = 'standard';
UPDATE quota_configs SET translate_max_concurrent_tasks = 3, updated_at = NOW() WHERE tier_code = 'pro';
UPDATE quota_configs SET translate_max_concurrent_tasks = 4, updated_at = NOW() WHERE tier_code = 'ultra';
UPDATE quota_configs SET translate_max_concurrent_tasks = 5, updated_at = NOW() WHERE tier_code = 'ultimate';

-- 查看更新结果
SELECT tier_code, tier_name, translate_max_concurrent_tasks FROM quota_configs ORDER BY tier_code;
