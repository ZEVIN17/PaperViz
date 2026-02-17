-- 高亮/划线区分原文与翻译 PDF
-- 原文 PDF 与翻译 PDF 的标注分别存储，通过 source 区分

ALTER TABLE highlights
ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'original'
CHECK (source IN ('original', 'translated'));

COMMENT ON COLUMN highlights.source IS 'original = 原文PDF区, translated = 翻译PDF区';

-- 为按 paper + user + source 查询建索引（可选，便于按来源过滤）
CREATE INDEX IF NOT EXISTS idx_highlights_paper_user_source
ON highlights(paper_id, user_id, source);
