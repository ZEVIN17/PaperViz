-- ============================================
-- PaperViz 数据库模式
-- Supabase PostgreSQL
-- 创建时间: 2026-02-08
-- ============================================

-- 启用 UUID 扩展
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================
-- 1. 用户配置表 (profiles)
-- 关联 Supabase auth.users
-- ============================================
CREATE TABLE IF NOT EXISTS profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    usage_limit INTEGER DEFAULT 20 NOT NULL,
    is_pro BOOLEAN DEFAULT FALSE NOT NULL,
    display_name TEXT,
    avatar_url TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- 教育邮箱验证函数
CREATE OR REPLACE FUNCTION public.check_edu_email()
RETURNS TRIGGER AS $$
BEGIN
    -- 只允许 .edu 或 .edu.cn 结尾的教育邮箱（不区分大小写）
    IF NEW.email !~* '(\.edu|\.edu\.cn)$' THEN
        RAISE EXCEPTION '仅支持 .edu 或 .edu.cn 结尾的教育邮箱注册';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 绑定到 auth.users 表，在插入前校验邮箱
DROP TRIGGER IF EXISTS ensure_edu_email ON auth.users;
CREATE TRIGGER ensure_edu_email
    BEFORE INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.check_edu_email();

-- 创建用户时自动创建配置记录
CREATE OR REPLACE FUNCTION handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO profiles (id, display_name)
    VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data->>'name', 'Researcher'));
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 触发器：新用户注册时自动创建配置
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION handle_new_user();

-- ============================================
-- 2. 项目表 (projects) - 用于组织论文
-- ============================================
CREATE TABLE IF NOT EXISTS projects (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    subtitle TEXT,
    color TEXT DEFAULT '#782F2F' NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- 创建索引优化查询
CREATE INDEX IF NOT EXISTS idx_projects_user_id ON projects(user_id);

-- ============================================
-- 3. 论文表 (papers) - 核心数据
-- ============================================
CREATE TYPE paper_status AS ENUM ('uploading', 'processing', 'ready', 'failed');

CREATE TABLE IF NOT EXISTS papers (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    file_url TEXT NOT NULL,
    filename TEXT NOT NULL,
    full_text TEXT,
    status paper_status DEFAULT 'uploading' NOT NULL,
    authors TEXT,
    year INTEGER,
    progress INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- 创建索引优化查询
CREATE INDEX IF NOT EXISTS idx_papers_user_id ON papers(user_id);
CREATE INDEX IF NOT EXISTS idx_papers_project_id ON papers(project_id);
CREATE INDEX IF NOT EXISTS idx_papers_status ON papers(status);

-- ============================================
-- 4. 聊天记录表 (chats)
-- ============================================
CREATE TABLE IF NOT EXISTS chats (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    paper_id UUID NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- 创建索引优化查询
CREATE INDEX IF NOT EXISTS idx_chats_paper_id ON chats(paper_id);
CREATE INDEX IF NOT EXISTS idx_chats_user_id ON chats(user_id);
CREATE INDEX IF NOT EXISTS idx_chats_created_at ON chats(created_at);

-- ============================================
-- 5. 高亮标注表 (highlights)
-- ============================================
CREATE TABLE IF NOT EXISTS highlights (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    paper_id UUID NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    position_data JSONB NOT NULL,  -- 存储 react-pdf-highlighter 坐标
    content TEXT,                   -- 高亮的文本内容
    annotation TEXT,                -- 用户注释
    color TEXT DEFAULT '#FFEB3B',   -- 高亮颜色
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- 创建索引优化查询
CREATE INDEX IF NOT EXISTS idx_highlights_paper_id ON highlights(paper_id);
CREATE INDEX IF NOT EXISTS idx_highlights_user_id ON highlights(user_id);

-- ============================================
-- 6. 行级安全策略 (RLS)
-- ============================================

-- 启用 RLS
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE papers ENABLE ROW LEVEL SECURITY;
ALTER TABLE chats ENABLE ROW LEVEL SECURITY;
ALTER TABLE highlights ENABLE ROW LEVEL SECURITY;

-- profiles: 用户只能访问自己的配置
CREATE POLICY "用户可以查看自己的配置" ON profiles
    FOR SELECT USING (auth.uid() = id);

CREATE POLICY "用户可以更新自己的配置" ON profiles
    FOR UPDATE USING (auth.uid() = id);

-- projects: 用户只能访问自己的项目
CREATE POLICY "用户可以查看自己的项目" ON projects
    FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "用户可以创建自己的项目" ON projects
    FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "用户可以更新自己的项目" ON projects
    FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "用户可以删除自己的项目" ON projects
    FOR DELETE USING (auth.uid() = user_id);

-- papers: 用户只能访问自己的论文
CREATE POLICY "用户可以查看自己的论文" ON papers
    FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "用户可以创建自己的论文" ON papers
    FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "用户可以更新自己的论文" ON papers
    FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "用户可以删除自己的论文" ON papers
    FOR DELETE USING (auth.uid() = user_id);

-- 服务角色可以更新任何论文（用于 OCR 回调）
CREATE POLICY "服务角色可以更新论文" ON papers
    FOR UPDATE USING (auth.role() = 'service_role');

-- chats: 用户只能访问自己的聊天记录
CREATE POLICY "用户可以查看自己的聊天" ON chats
    FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "用户可以创建自己的聊天" ON chats
    FOR INSERT WITH CHECK (auth.uid() = user_id);

-- highlights: 用户只能访问自己的高亮标注
CREATE POLICY "用户可以查看自己的高亮" ON highlights
    FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "用户可以创建自己的高亮" ON highlights
    FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "用户可以更新自己的高亮" ON highlights
    FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "用户可以删除自己的高亮" ON highlights
    FOR DELETE USING (auth.uid() = user_id);

-- ============================================
-- 7. 更新时间戳触发器
-- ============================================
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER update_profiles_updated_at
    BEFORE UPDATE ON profiles
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER update_projects_updated_at
    BEFORE UPDATE ON projects
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER update_papers_updated_at
    BEFORE UPDATE ON papers
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER update_highlights_updated_at
    BEFORE UPDATE ON highlights
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();
