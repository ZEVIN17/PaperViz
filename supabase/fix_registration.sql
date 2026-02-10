-- ============================================
-- PaperViz 注册问题紧急修复 SQL
-- 请在 Supabase SQL Editor 中执行此脚本
-- ============================================

-- 步骤 1: 移除所有可能导致问题的触发器
DROP TRIGGER IF EXISTS ensure_edu_email ON auth.users;
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;

-- 步骤 2: 删除可能有问题的触发器函数
DROP FUNCTION IF EXISTS public.check_edu_email();
DROP FUNCTION IF EXISTS public.handle_new_user();

-- 步骤 3: 确保 profiles 表存在且结构正确
CREATE TABLE IF NOT EXISTS profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    usage_limit INTEGER DEFAULT 20 NOT NULL,
    is_pro BOOLEAN DEFAULT FALSE NOT NULL,
    display_name TEXT,
    avatar_url TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- 步骤 4: 启用 RLS 但添加允许策略
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;

-- 确保服务角色可以插入
DROP POLICY IF EXISTS "Service role can insert profiles" ON profiles;
CREATE POLICY "Service role can insert profiles" ON profiles
    FOR INSERT WITH CHECK (true);

-- 用户可以查看自己的配置
DROP POLICY IF EXISTS "用户可以查看自己的配置" ON profiles;
CREATE POLICY "用户可以查看自己的配置" ON profiles
    FOR SELECT USING (auth.uid() = id);

-- 用户可以更新自己的配置
DROP POLICY IF EXISTS "用户可以更新自己的配置" ON profiles;
CREATE POLICY "用户可以更新自己的配置" ON profiles
    FOR UPDATE USING (auth.uid() = id);

-- 步骤 5: 重新创建安全的 handle_new_user 触发器
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    INSERT INTO public.profiles (id, display_name)
    VALUES (
        NEW.id, 
        COALESCE(NEW.raw_user_meta_data->>'full_name', 'Researcher')
    )
    ON CONFLICT (id) DO NOTHING;  -- 如果已存在则跳过，避免错误
    RETURN NEW;
END;
$$;

-- 步骤 6: 绑定触发器到 auth.users
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 完成！现在可以测试注册了
SELECT '✅ 修复完成！请刷新前端页面重新测试注册' AS status;
