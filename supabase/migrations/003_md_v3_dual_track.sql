-- ============================================
-- PaperViz v3: MD 双轨 + 并行翻译 + 图表资产
-- 确保 paper_translations 和 paper_figures 完整对齐
-- ============================================

-- 1. paper_translations 补齐字段（幂等）
ALTER TABLE paper_translations
    ADD COLUMN IF NOT EXISTS source_paragraphs   JSONB,
    ADD COLUMN IF NOT EXISTS translated_paragraphs JSONB,
    ADD COLUMN IF NOT EXISTS total_paragraphs    INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS translated_count    INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS model               TEXT,
    ADD COLUMN IF NOT EXISTS extracted_by         TEXT,
    ADD COLUMN IF NOT EXISTS markdown_content     TEXT,
    ADD COLUMN IF NOT EXISTS markdown_zh          TEXT,
    ADD COLUMN IF NOT EXISTS figure_urls          TEXT[],
    ADD COLUMN IF NOT EXISTS schema_version       VARCHAR(10) DEFAULT 'v1';

-- 2. paper_figures 补齐 image_url 列（v3 存储图表截图地址）
ALTER TABLE paper_figures
    ADD COLUMN IF NOT EXISTS image_url TEXT;

-- 3. 更新时间戳触发器（paper_translations）
DROP TRIGGER IF EXISTS update_paper_translations_updated_at ON paper_translations;
CREATE TRIGGER update_paper_translations_updated_at
    BEFORE UPDATE ON paper_translations
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- 4. 注释说明各字段用途
COMMENT ON COLUMN paper_translations.source_paragraphs    IS 'JSONB: 元信息或原文段落数组';
COMMENT ON COLUMN paper_translations.translated_paragraphs IS 'JSONB: 翻译后的结构化 blocks 数组';
COMMENT ON COLUMN paper_translations.markdown_content      IS '原始 Markdown（OCR/提取产物）';
COMMENT ON COLUMN paper_translations.markdown_zh           IS '翻译后的中文 Markdown';
COMMENT ON COLUMN paper_translations.figure_urls           IS '引用的图片 URL 数组，用于校验/预加载';
COMMENT ON COLUMN paper_translations.schema_version        IS 'md_v3 = 新双轨格式；v1/v3 = 旧格式';
COMMENT ON COLUMN paper_translations.extracted_by          IS '提取来源: paddle_job / paddle_sync / pymupdf';
COMMENT ON COLUMN paper_translations.total_paragraphs      IS '待翻译段落总数';
COMMENT ON COLUMN paper_translations.translated_count      IS '已翻译段落数';

COMMENT ON COLUMN paper_figures.image_url IS '图表/表格截图的 R2 公开 URL';
