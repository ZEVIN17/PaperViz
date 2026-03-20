-- ============================================
-- PaperViz AI 阅读助手第一阶段：数据库表结构迁移
-- ============================================

DO $$ BEGIN
    CREATE TYPE parse_status_enum AS ENUM ('unparsed', 'parsing', 'parsed', 'failed', 'low_quality');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

ALTER TABLE papers ADD COLUMN IF NOT EXISTS parse_status parse_status_enum DEFAULT 'unparsed';
ALTER TABLE papers ADD COLUMN IF NOT EXISTS parse_progress INTEGER DEFAULT 0;
ALTER TABLE papers ADD COLUMN IF NOT EXISTS llm_cache_ttl INTEGER DEFAULT 3600;

-- ============================================
-- 1. 新增 paper_chunks 表
-- ============================================
CREATE TABLE IF NOT EXISTS paper_chunks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    paper_id UUID NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
    chunk_index INTEGER,
    content TEXT,
    section_type VARCHAR(255),
    tokens INTEGER,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_paper_id_section ON paper_chunks(paper_id, section_type);

-- ============================================
-- 2. 修改/新增 paper_figures 表
-- ============================================
CREATE TABLE IF NOT EXISTS paper_figures (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    paper_id UUID NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
    figure_num VARCHAR(255),
    caption TEXT,
    image_url TEXT,
    thumbnail_url TEXT,
    page_num INTEGER,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

ALTER TABLE paper_figures ADD COLUMN IF NOT EXISTS figure_num VARCHAR(255);
ALTER TABLE paper_figures ADD COLUMN IF NOT EXISTS image_url TEXT;
ALTER TABLE paper_figures ADD COLUMN IF NOT EXISTS thumbnail_url TEXT;
ALTER TABLE paper_figures ADD COLUMN IF NOT EXISTS page_num INTEGER;

CREATE INDEX IF NOT EXISTS idx_paper_figures_pid ON paper_figures(paper_id);

-- ============================================
-- 3. 新增 etl_tasks 表
-- ============================================
CREATE TABLE IF NOT EXISTS etl_tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    paper_id UUID NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    status VARCHAR(50) DEFAULT 'pending',
    progress INTEGER DEFAULT 0,
    error_msg TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_etl_tasks_paper_id ON etl_tasks(paper_id);

-- ============================================
-- 4. 行级安全策略 (RLS)
-- ============================================
ALTER TABLE paper_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE paper_figures ENABLE ROW LEVEL SECURITY;
ALTER TABLE etl_tasks ENABLE ROW LEVEL SECURITY;

-- paper_chunks
DROP POLICY IF EXISTS "User can view own paper chunks" ON paper_chunks;
CREATE POLICY "User can view own paper chunks" ON paper_chunks
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM papers
            WHERE papers.id = paper_chunks.paper_id
            AND papers.user_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "Service role can manage paper chunks" ON paper_chunks;
CREATE POLICY "Service role can manage paper chunks" ON paper_chunks
    FOR ALL USING (auth.role() = 'service_role');

-- paper_figures
DROP POLICY IF EXISTS "User can view own paper figures" ON paper_figures;
CREATE POLICY "User can view own paper figures" ON paper_figures
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM papers
            WHERE papers.id = paper_figures.paper_id
            AND papers.user_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "Service role can manage paper figures" ON paper_figures;
CREATE POLICY "Service role can manage paper figures" ON paper_figures
    FOR ALL USING (auth.role() = 'service_role');

-- etl_tasks
DROP POLICY IF EXISTS "User can view own etl tasks" ON etl_tasks;
CREATE POLICY "User can view own etl tasks" ON etl_tasks
    FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Service role can manage etl tasks" ON etl_tasks;
CREATE POLICY "Service role can manage etl tasks" ON etl_tasks
    FOR ALL USING (auth.role() = 'service_role');

-- ============================================
-- 5. 触发器
-- ============================================
DROP TRIGGER IF EXISTS update_etl_tasks_updated_at ON etl_tasks;
CREATE TRIGGER update_etl_tasks_updated_at
    BEFORE UPDATE ON etl_tasks
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

SELECT '✅ AI助手表结构更新完成' AS status;
