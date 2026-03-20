-- ============================================
-- PaperViz 完整数据库模式（统一版）
-- Supabase PostgreSQL
-- 包含：基础表 + 注册修复 + 阶段一扩展（元数据拆解）
-- 最后更新: 2026-02-12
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

-- ============================================
-- 2. 项目表 (projects) — 用于组织论文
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

CREATE INDEX IF NOT EXISTS idx_projects_user_id ON projects(user_id);

-- ============================================
-- 3. 论文表 (papers) — 核心数据
-- ============================================
DO $$ BEGIN
    CREATE TYPE paper_status AS ENUM ('uploading', 'processing', 'ready', 'failed');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS papers (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    file_url TEXT NOT NULL,
    filename TEXT NOT NULL,
    title TEXT,                                          -- 用户自定义标题
    full_text TEXT,                                      -- OCR 提取的全文
    status paper_status DEFAULT 'uploading' NOT NULL,
    authors TEXT,
    year INTEGER,
    progress INTEGER DEFAULT 0,
    deleted_at TIMESTAMPTZ,                              -- 软删除时间戳
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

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
    position_data JSONB NOT NULL,       -- react-pdf-highlighter 坐标
    content TEXT,                        -- 高亮的文本内容
    annotation TEXT,                     -- 用户注释
    color TEXT DEFAULT '#FFEB3B',        -- 高亮颜色
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_highlights_paper_id ON highlights(paper_id);
CREATE INDEX IF NOT EXISTS idx_highlights_user_id ON highlights(user_id);

-- ============================================
-- 6. 论文结构化元数据表 (paper_metadata)
-- 用于逐层披露机制的数据拆解存储
-- ============================================
CREATE TABLE IF NOT EXISTS paper_metadata (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    paper_id UUID NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
    section_type TEXT NOT NULL,         -- 'abstract', 'introduction', 'methodology', 'results', 'conclusion', 'references', 'custom'
    section_title TEXT,                 -- 章节标题原文
    content TEXT NOT NULL,              -- 该章节的文本内容
    page_start INTEGER,                -- 起始页码
    page_end INTEGER,                  -- 结束页码
    sort_order INTEGER DEFAULT 0,       -- 排序顺序
    token_count INTEGER,               -- Token 数估算（用于逐层披露策略）
    summary TEXT,                      -- AI 生成的章节摘要（稍后填充）
    keywords JSONB,                    -- 关键词提取（稍后填充）
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_paper_metadata_paper_id ON paper_metadata(paper_id);
CREATE INDEX IF NOT EXISTS idx_paper_metadata_section_type ON paper_metadata(section_type);

-- ============================================
-- 7. 论文图表元数据表 (paper_figures)
-- 用于论文视界功能的图表索引
-- ============================================
CREATE TABLE IF NOT EXISTS paper_figures (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    paper_id UUID NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
    figure_type TEXT NOT NULL,          -- 'figure', 'table', 'equation'
    caption TEXT,                       -- 图表标题
    description TEXT,                   -- AI 生成的描述（稍后填充）
    page_number INTEGER,               -- 所在页码
    position_data JSONB,               -- 位置坐标信息
    sort_order INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_paper_figures_paper_id ON paper_figures(paper_id);
CREATE INDEX IF NOT EXISTS idx_paper_figures_figure_type ON paper_figures(figure_type);

-- ============================================
-- 8. 笔记表 (notes) — 灵感便笺持久化
-- ============================================
CREATE TABLE IF NOT EXISTS notes (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    paper_id UUID NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    content TEXT NOT NULL,              -- Tiptap JSON 或 HTML 内容
    format TEXT DEFAULT 'tiptap_json',  -- 'tiptap_json', 'html', 'plain'
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notes_paper_id ON notes(paper_id);
CREATE INDEX IF NOT EXISTS idx_notes_user_id ON notes(user_id);

-- ============================================
-- 9. 行级安全策略 (RLS)
-- ============================================

-- 启用 RLS
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE papers ENABLE ROW LEVEL SECURITY;
ALTER TABLE chats ENABLE ROW LEVEL SECURITY;
ALTER TABLE highlights ENABLE ROW LEVEL SECURITY;
ALTER TABLE paper_metadata ENABLE ROW LEVEL SECURITY;
ALTER TABLE paper_figures ENABLE ROW LEVEL SECURITY;
ALTER TABLE notes ENABLE ROW LEVEL SECURITY;

-- profiles
DROP POLICY IF EXISTS "Service role can insert profiles" ON profiles;
CREATE POLICY "Service role can insert profiles" ON profiles
    FOR INSERT WITH CHECK (true);

DROP POLICY IF EXISTS "用户可以查看自己的配置" ON profiles;
CREATE POLICY "用户可以查看自己的配置" ON profiles
    FOR SELECT USING (auth.uid() = id);

DROP POLICY IF EXISTS "用户可以更新自己的配置" ON profiles;
CREATE POLICY "用户可以更新自己的配置" ON profiles
    FOR UPDATE USING (auth.uid() = id);

-- projects
DROP POLICY IF EXISTS "用户可以查看自己的项目" ON projects;
CREATE POLICY "用户可以查看自己的项目" ON projects
    FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "用户可以创建自己的项目" ON projects;
CREATE POLICY "用户可以创建自己的项目" ON projects
    FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "用户可以更新自己的项目" ON projects;
CREATE POLICY "用户可以更新自己的项目" ON projects
    FOR UPDATE USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "用户可以删除自己的项目" ON projects;
CREATE POLICY "用户可以删除自己的项目" ON projects
    FOR DELETE USING (auth.uid() = user_id);

-- papers
DROP POLICY IF EXISTS "用户可以查看自己的论文" ON papers;
CREATE POLICY "用户可以查看自己的论文" ON papers
    FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "用户可以创建自己的论文" ON papers;
CREATE POLICY "用户可以创建自己的论文" ON papers
    FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "用户可以更新自己的论文" ON papers;
CREATE POLICY "用户可以更新自己的论文" ON papers
    FOR UPDATE USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "用户可以删除自己的论文" ON papers;
CREATE POLICY "用户可以删除自己的论文" ON papers
    FOR DELETE USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "服务角色可以更新论文" ON papers;
CREATE POLICY "服务角色可以更新论文" ON papers
    FOR ALL USING (auth.role() = 'service_role');

-- chats
DROP POLICY IF EXISTS "用户可以查看自己的聊天" ON chats;
CREATE POLICY "用户可以查看自己的聊天" ON chats
    FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "用户可以创建自己的聊天" ON chats;
CREATE POLICY "用户可以创建自己的聊天" ON chats
    FOR INSERT WITH CHECK (auth.uid() = user_id);

-- highlights
DROP POLICY IF EXISTS "用户可以查看自己的高亮" ON highlights;
CREATE POLICY "用户可以查看自己的高亮" ON highlights
    FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "用户可以创建自己的高亮" ON highlights;
CREATE POLICY "用户可以创建自己的高亮" ON highlights
    FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "用户可以更新自己的高亮" ON highlights;
CREATE POLICY "用户可以更新自己的高亮" ON highlights
    FOR UPDATE USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "用户可以删除自己的高亮" ON highlights;
CREATE POLICY "用户可以删除自己的高亮" ON highlights
    FOR DELETE USING (auth.uid() = user_id);

-- paper_metadata: 通过 papers 表的 user_id 间接控制
DROP POLICY IF EXISTS "用户可以查看自己论文的元数据" ON paper_metadata;
CREATE POLICY "用户可以查看自己论文的元数据" ON paper_metadata
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM papers
            WHERE papers.id = paper_metadata.paper_id
            AND papers.user_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "服务角色可以管理论文元数据" ON paper_metadata;
CREATE POLICY "服务角色可以管理论文元数据" ON paper_metadata
    FOR ALL USING (auth.role() = 'service_role');

-- paper_figures: 同理
DROP POLICY IF EXISTS "用户可以查看自己论文的图表" ON paper_figures;
CREATE POLICY "用户可以查看自己论文的图表" ON paper_figures
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM papers
            WHERE papers.id = paper_figures.paper_id
            AND papers.user_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "服务角色可以管理论文图表" ON paper_figures;
CREATE POLICY "服务角色可以管理论文图表" ON paper_figures
    FOR ALL USING (auth.role() = 'service_role');

-- notes
DROP POLICY IF EXISTS "用户可以查看自己的笔记" ON notes;
CREATE POLICY "用户可以查看自己的笔记" ON notes
    FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "用户可以创建自己的笔记" ON notes;
CREATE POLICY "用户可以创建自己的笔记" ON notes
    FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "用户可以更新自己的笔记" ON notes;
CREATE POLICY "用户可以更新自己的笔记" ON notes
    FOR UPDATE USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "用户可以删除自己的笔记" ON notes;
CREATE POLICY "用户可以删除自己的笔记" ON notes
    FOR DELETE USING (auth.uid() = user_id);

-- ============================================
-- 10. 更新时间戳触发器
-- ============================================
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS update_profiles_updated_at ON profiles;
CREATE TRIGGER update_profiles_updated_at
    BEFORE UPDATE ON profiles
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

DROP TRIGGER IF EXISTS update_projects_updated_at ON projects;
CREATE TRIGGER update_projects_updated_at
    BEFORE UPDATE ON projects
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

DROP TRIGGER IF EXISTS update_papers_updated_at ON papers;
CREATE TRIGGER update_papers_updated_at
    BEFORE UPDATE ON papers
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

DROP TRIGGER IF EXISTS update_highlights_updated_at ON highlights;
CREATE TRIGGER update_highlights_updated_at
    BEFORE UPDATE ON highlights
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

DROP TRIGGER IF EXISTS update_notes_updated_at ON notes;
CREATE TRIGGER update_notes_updated_at
    BEFORE UPDATE ON notes
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ============================================
-- 11. 用户注册触发器（安全版）
-- 移除了 .edu 邮箱限制，新用户自动创建 profile
-- ============================================
DROP TRIGGER IF EXISTS ensure_edu_email ON auth.users;
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
DROP FUNCTION IF EXISTS public.check_edu_email();
DROP FUNCTION IF EXISTS public.handle_new_user();

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    project_id UUID;
    paper_id UUID;
BEGIN
    -- 1. 创建 User Profile
    INSERT INTO public.profiles (id, display_name)
    VALUES (
        NEW.id,
        COALESCE(NEW.raw_user_meta_data->>'full_name', 'Researcher')
    )
    ON CONFLICT (id) DO NOTHING;

    -- 2. 创建默认项目 "欢迎来到PaperViz"
    INSERT INTO public.projects (user_id, title, subtitle, color)
    VALUES (NEW.id, '欢迎来到PaperViz', '快速上手指南', '#782F2F')
    RETURNING id INTO project_id;

    -- 3. 创建 Demo 论文 "Attention Is All You Need"
    -- 注意：file_url 指向前端 public 目录下的演示文件
    INSERT INTO public.papers (user_id, project_id, title, filename, file_url, status, authors, year)
    VALUES (
        NEW.id, 
        project_id, 
        'Attention Is All You Need', 
        'Attention is all you need.pdf', 
        '/papers/Attention is all you need.pdf', 
        'ready', 
        'Ashish Vaswani, Noam Shazeer, Niki Parmar, et al.', 
        2017
    )
    RETURNING id INTO paper_id;

    RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============================================
-- 完成
-- ============================================
SELECT '✅ PaperViz 数据库初始化完成！共创建 8 张表（profiles, projects, papers, chats, highlights, paper_metadata, paper_figures, notes）' AS status;
