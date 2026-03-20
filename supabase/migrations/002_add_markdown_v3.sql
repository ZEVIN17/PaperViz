-- PaperViz v3: 添加 Markdown 双语混排字段
-- 运行方式: 在 Supabase SQL Editor 中执行

-- 1. 添加 markdown_content 字段（存储双语 Markdown）
ALTER TABLE paper_translations
ADD COLUMN IF NOT EXISTS markdown_content TEXT;

-- 2. 添加 markdown_zh 字段（存储纯中文 Markdown，备用）
ALTER TABLE paper_translations
ADD COLUMN IF NOT EXISTS markdown_zh TEXT;

-- 3. 添加 figure_urls 字段（存储图片 URL 数组）
ALTER TABLE paper_translations
ADD COLUMN IF NOT EXISTS figure_urls TEXT[];

-- 4. 添加 schema_version 字段（v1/v3 区分新旧格式）
ALTER TABLE paper_translations
ADD COLUMN IF NOT EXISTS schema_version VARCHAR(10) DEFAULT 'v1';

-- 5. 清理旧的失败记录（可选）
-- DELETE FROM paper_translations WHERE status = 'failed';
