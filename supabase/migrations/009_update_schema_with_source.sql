-- 更新 highlights 表 schema，添加 source 字段
-- 此迁移确保所有必要的字段和索引都存在

-- 添加 source 字段（如果不存在）
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'highlights' AND column_name = 'source'
    ) THEN
        ALTER TABLE highlights ADD COLUMN source TEXT NOT NULL DEFAULT 'original';
        ALTER TABLE highlights ADD CONSTRAINT check_source CHECK (source IN ('original', 'translated'));
    END IF;
END $$;

-- 添加索引（如果不存在）
CREATE INDEX IF NOT EXISTS idx_highlights_paper_user_source
ON highlights(paper_id, user_id, source);

-- 添加注释
COMMENT ON COLUMN highlights.source IS 'original = 原文PDF区, translated = 翻译PDF区';

-- 为现有数据设置默认值
UPDATE highlights SET source = 'original' WHERE source IS NULL;
