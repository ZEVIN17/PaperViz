-- ============================================
-- PaperViz PDF Service 数据库迁移
-- 创建 pdf_extract_tasks 表用于记录 PDF 提取任务状态
-- ============================================

-- 创建 pdf_extract_tasks 表
CREATE TABLE IF NOT EXISTS pdf_extract_tasks (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    paper_id UUID NOT NULL UNIQUE,
    status VARCHAR(50) NOT NULL DEFAULT 'pending',
    extract_mode VARCHAR(20) DEFAULT 'text',
    progress_percent INTEGER DEFAULT 0,
    page_count INTEGER DEFAULT 0,
    text_length INTEGER DEFAULT 0,
    text_url TEXT,
    error_message TEXT,
    celery_task_id VARCHAR(100),
    retry_count INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ
);

-- 添加 CHECK 约束限制 status 值
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint 
        WHERE conname = 'pdf_extract_tasks_status_check'
    ) THEN
        ALTER TABLE pdf_extract_tasks 
        ADD CONSTRAINT pdf_extract_tasks_status_check 
        CHECK (status IN ('pending', 'extracting', 'completed', 'failed', 'cancelled'));
    END IF;
END $$;

-- 创建索引
CREATE INDEX IF NOT EXISTS idx_pdf_extract_tasks_paper_id 
    ON pdf_extract_tasks(paper_id);
CREATE INDEX IF NOT EXISTS idx_pdf_extract_tasks_status 
    ON pdf_extract_tasks(status);
CREATE INDEX IF NOT EXISTS idx_pdf_extract_tasks_celery_task_id 
    ON pdf_extract_tasks(celery_task_id);

-- 添加注释
COMMENT ON TABLE pdf_extract_tasks IS 'PDF 提取任务记录表（AGPL-3.0 隔离服务）';
COMMENT ON COLUMN pdf_extract_tasks.status IS '任务状态: pending/extracting/completed/failed/cancelled';
COMMENT ON COLUMN pdf_extract_tasks.extract_mode IS '提取模式: text/markdown';
