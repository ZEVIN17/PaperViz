-- ============================================
-- PaperViz 用户分层与额度管理系统 - 数据库迁移
-- Supabase PostgreSQL
-- 创建时间: 2026-02-23
-- ============================================

-- 启用 UUID 扩展
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================
-- 1. 用户层级表 (user_tiers)
-- ============================================
CREATE TABLE IF NOT EXISTS user_tiers (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
    tier_code VARCHAR(50) NOT NULL CHECK (tier_code IN ('standard', 'pro', 'ultra', 'ultimate')),
    tier_name VARCHAR(100) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    effective_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expired_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 索引
CREATE INDEX IF NOT EXISTS idx_user_tiers_user_id ON user_tiers(user_id);
CREATE INDEX IF NOT EXISTS idx_user_tiers_tier_code ON user_tiers(tier_code);

-- ============================================
-- 2. 系统额度配置表 (quota_configs)
-- ============================================
CREATE TABLE IF NOT EXISTS quota_configs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tier_code VARCHAR(50) NOT NULL UNIQUE CHECK (tier_code IN ('standard', 'pro', 'ultra', 'ultimate')),
    tier_name VARCHAR(100) NOT NULL,
    
    -- 基础管理额度
    project_max_count INTEGER NOT NULL DEFAULT -1,
    paper_max_count INTEGER NOT NULL DEFAULT -1,
    note_max_count INTEGER NOT NULL DEFAULT -1,
    
    -- 云端存储额度
    storage_max_capacity_mb INTEGER NOT NULL DEFAULT -1,
    single_file_max_size_mb INTEGER NOT NULL DEFAULT -1,
    
    -- PDF翻译额度
    translate_max_papers_monthly INTEGER NOT NULL DEFAULT -1,
    translate_max_pages_per_paper INTEGER NOT NULL DEFAULT -1,
    translate_max_pages_monthly INTEGER NOT NULL DEFAULT -1,
    translate_max_concurrent_tasks INTEGER NOT NULL DEFAULT -1,
    
    -- AI对话额度
    chat_max_tokens_monthly BIGINT NOT NULL DEFAULT -1,
    chat_max_context_turns INTEGER NOT NULL DEFAULT -1,
    chat_allow_plus_model BOOLEAN NOT NULL DEFAULT false,
    
    -- OCR解析额度
    ocr_max_pages_monthly INTEGER NOT NULL DEFAULT -1,
    
    -- 基础配置
    is_internal BOOLEAN NOT NULL DEFAULT false,
    cost_ceil_monthly DECIMAL(10, 2) NOT NULL DEFAULT -1,
    
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 索引
CREATE INDEX IF NOT EXISTS idx_quota_configs_tier_code ON quota_configs(tier_code);

-- ============================================
-- 3. 用户月度用量统计表 (user_usage_monthly)
-- ============================================
CREATE TABLE IF NOT EXISTS user_usage_monthly (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    stat_year INTEGER NOT NULL,
    stat_month INTEGER NOT NULL,
    
    -- 用量统计项
    project_current_count INTEGER NOT NULL DEFAULT 0,
    paper_current_count INTEGER NOT NULL DEFAULT 0,
    storage_used_mb DECIMAL(10, 2) NOT NULL DEFAULT 0,
    translate_papers_used INTEGER NOT NULL DEFAULT 0,
    translate_pages_used INTEGER NOT NULL DEFAULT 0,
    translate_running_tasks INTEGER NOT NULL DEFAULT 0,
    chat_tokens_used BIGINT NOT NULL DEFAULT 0,
    ocr_pages_used INTEGER NOT NULL DEFAULT 0,
    cost_total_monthly DECIMAL(10, 4) NOT NULL DEFAULT 0,
    
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    
    -- 唯一约束：单用户单月唯一一条记录
    UNIQUE(user_id, stat_year, stat_month)
);

-- 索引
CREATE INDEX IF NOT EXISTS idx_user_usage_user_month ON user_usage_monthly(user_id, stat_year, stat_month);

-- ============================================
-- 4. 额度操作日志表 (quota_operation_logs)
-- ============================================
CREATE TABLE IF NOT EXISTS quota_operation_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL,
    operation_type VARCHAR(50) NOT NULL CHECK (operation_type IN ('tier_change', 'quota_used', 'over_limit_intercept', 'cost_alert', 'monthly_reset')),
    operation_content JSONB NOT NULL,
    client_ip VARCHAR(45),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 索引
CREATE INDEX IF NOT EXISTS idx_quota_logs_user_id ON quota_operation_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_quota_logs_created_at ON quota_operation_logs(created_at);

-- ============================================
-- 5. 行级安全策略 (RLS)
-- ============================================

-- 启用 RLS
ALTER TABLE user_tiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE quota_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_usage_monthly ENABLE ROW LEVEL SECURITY;
ALTER TABLE quota_operation_logs ENABLE ROW LEVEL SECURITY;

-- user_tiers RLS
-- 仅用户本人可查看自己的层级信息
DROP POLICY IF EXISTS "用户可查看自己的层级" ON user_tiers;
CREATE POLICY "用户可查看自己的层级" ON user_tiers
    FOR SELECT USING (auth.uid() = user_id);

-- 服务端可插入/更新用户层级
DROP POLICY IF EXISTS "服务角色可管理用户层级" ON user_tiers;
CREATE POLICY "服务角色可管理用户层级" ON user_tiers
    FOR ALL USING (auth.role() = 'service_role');

-- quota_configs RLS
-- 仅服务端可读写，普通用户无任何权限
DROP POLICY IF EXISTS "服务角色可读写额度配置" ON quota_configs;
CREATE POLICY "服务角色可读写额度配置" ON quota_configs
    FOR ALL USING (auth.role() = 'service_role');

-- user_usage_monthly RLS
-- 仅用户本人可查看自己的用量
DROP POLICY IF EXISTS "用户可查看自己的用量" ON user_usage_monthly;
CREATE POLICY "用户可查看自己的用量" ON user_usage_monthly
    FOR SELECT USING (auth.uid() = user_id);

-- 服务端可管理用量
DROP POLICY IF EXISTS "服务角色可管理用户用量" ON user_usage_monthly;
CREATE POLICY "服务角色可管理用户用量" ON user_usage_monthly
    FOR ALL USING (auth.role() = 'service_role');

-- quota_operation_logs RLS
-- 仅服务端可读写
DROP POLICY IF EXISTS "服务角色可读写操作日志" ON quota_operation_logs;
CREATE POLICY "服务角色可读写操作日志" ON quota_operation_logs
    FOR ALL USING (auth.role() = 'service_role');

-- ============================================
-- 6. 更新时间戳触发器
-- ============================================
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS update_user_tiers_updated_at ON user_tiers;
CREATE TRIGGER update_user_tiers_updated_at
    BEFORE UPDATE ON user_tiers
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

DROP TRIGGER IF EXISTS update_quota_configs_updated_at ON quota_configs;
CREATE TRIGGER update_quota_configs_updated_at
    BEFORE UPDATE ON quota_configs
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

DROP TRIGGER IF EXISTS update_user_usage_monthly_updated_at ON user_usage_monthly;
CREATE TRIGGER update_user_usage_monthly_updated_at
    BEFORE UPDATE ON user_usage_monthly
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ============================================
-- 7. 初始化额度配置数据
-- ============================================

-- 插入4个层级的额度配置
INSERT INTO quota_configs (
    tier_code, tier_name,
    project_max_count, paper_max_count, note_max_count,
    storage_max_capacity_mb, single_file_max_size_mb,
    translate_max_papers_monthly, translate_max_pages_per_paper, translate_max_pages_monthly, translate_max_concurrent_tasks,
    chat_max_tokens_monthly, chat_max_context_turns, chat_allow_plus_model,
    ocr_max_pages_monthly,
    is_internal, cost_ceil_monthly
) VALUES 
(
    'standard', '标准版',
    10, 50, -1,
    500, 10,
    5, 30, 750, 1,
    25000000, 3, false,
    50,
    false, 1.00
),
(
    'pro', '专业版',
    -1, -1, -1,
    1024, 50,
    25, 30, 750, 1,
    150000000, 8, true,
    200,
    false, 10.00
),
(
    'ultra', '科研版',
    -1, -1, -1,
    10240, 100,
    50, 50, 2500, 2,
    200000000, 15, true,
    500,
    false, 30.00
),
(
    'ultimate', '内部使用版',
    -1, -1, -1,
    51200, 100,
    -1, -1, -1, 3,
    -1, -1, true,
    -1,
    true, -1
)
ON CONFLICT (tier_code) DO NOTHING;

-- ============================================
-- 8. 用户注册时初始化用户层级和用量记录
-- ============================================

-- 新用户注册触发器：初始化层级和当月用量
CREATE OR REPLACE FUNCTION public.initialize_user_tier_and_usage()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    current_year INTEGER;
    current_month INTEGER;
BEGIN
    current_year := EXTRACT(YEAR FROM NOW());
    current_month := EXTRACT(MONTH FROM NOW());
    
    -- 1. 创建默认 standard 层级
    INSERT INTO public.user_tiers (user_id, tier_code, tier_name, is_active, effective_at, expired_at)
    VALUES (
        NEW.id,
        'standard',
        '标准版',
        true,
        NOW(),
        '9999-12-31 23:59:59+00'
    )
    ON CONFLICT (user_id) DO NOTHING;
    
    -- 2. 创建当月用量记录
    INSERT INTO public.user_usage_monthly (user_id, stat_year, stat_month)
    VALUES (NEW.id, current_year, current_month)
    ON CONFLICT (user_id, stat_year, stat_month) DO NOTHING;
    
    RETURN NEW;
END;
$$;

-- 确保触发器存在
DROP TRIGGER IF EXISTS initialize_user_tier_and_usage ON auth.users;
CREATE TRIGGER initialize_user_tier_and_usage
    AFTER INSERT ON auth.users
    FOR EACH ROW
    EXECUTE FUNCTION public.initialize_user_tier_and_usage();

-- ============================================
-- 9. 每月1号重置用量的定时任务
-- ============================================

-- 创建 cron 定时任务函数：每月1号00:00创建新月份用量记录
CREATE OR REPLACE FUNCTION public.monthly_usage_reset()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    current_year INTEGER;
    current_month INTEGER;
    all_users RECORD;
BEGIN
    current_year := EXTRACT(YEAR FROM NOW());
    current_month := EXTRACT(MONTH FROM NOW());
    
    -- 为所有用户创建新月份的用量记录
    FOR all_users IN SELECT id FROM auth.users WHERE is_super_admin = false LOOP
        INSERT INTO public.user_usage_monthly (user_id, stat_year, stat_month)
        VALUES (all_users.id, current_year, current_month)
        ON CONFLICT (user_id, stat_year, stat_month) DO NOTHING;
    END LOOP;
    
    -- 记录操作日志
    INSERT INTO public.quota_operation_logs (user_id, operation_type, operation_content)
    VALUES (NULL, 'monthly_reset', jsonb_build_object(
        'executed_at', NOW(),
        'year', current_year,
        'month', current_month
    ));
END;
$$;

-- 注意：在 Supabase Dashboard 中需要手动创建 cron job
-- 执行: SELECT cron.schedule('monthly-usage-reset', '0 0 1 * *', 'SELECT monthly_usage_reset()');

-- ============================================
-- 10. 原子递增用量 RPC 函数
-- ============================================
CREATE OR REPLACE FUNCTION public.increment_usage_field(
    p_user_id UUID,
    p_year INTEGER,
    p_month INTEGER,
    p_field TEXT,
    p_amount NUMERIC
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    current_value NUMERIC;
BEGIN
    -- 获取当前值
    EXECUTE format('SELECT %I FROM user_usage_monthly WHERE user_id = $1 AND stat_year = $2 AND stat_month = $3', p_field)
        INTO current_value
        USING p_user_id, p_year, p_month;
    
    -- 如果记录不存在，先创建
    IF current_value IS NULL THEN
        INSERT INTO user_usage_monthly (user_id, stat_year, stat_month)
        VALUES (p_user_id, p_year, p_month);
        
        current_value := 0;
    END IF;
    
    -- 原子递增
    EXECUTE format('UPDATE user_usage_monthly SET %I = %I + $1 WHERE user_id = $2 AND stat_year = $3 AND stat_month = $4',
        p_field, p_field)
        USING p_amount, p_user_id, p_year, p_month;
END;
$$;

-- ============================================
-- 完成
-- ============================================
SELECT '✅ PaperViz 用户分层与额度管理系统数据库迁移完成！' AS status;
