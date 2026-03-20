-- ============================================
-- Migration 006: Refactor translations for PDFMathTranslate (pdf2zh)
-- Adds columns to support Celery async tasks, page-level progress,
-- and dual translation modes (mono / dual).
-- ============================================

-- 1. New columns for the pdf2zh integration
ALTER TABLE paper_translations
  ADD COLUMN IF NOT EXISTS translation_mode VARCHAR(20) DEFAULT 'dual',
  ADD COLUMN IF NOT EXISTS celery_task_id VARCHAR(255),
  ADD COLUMN IF NOT EXISTS pdf2zh_task_id VARCHAR(255),
  ADD COLUMN IF NOT EXISTS progress_percent INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS progress_current INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS progress_total INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS translated_pdf_url TEXT,
  ADD COLUMN IF NOT EXISTS source_file_size BIGINT,
  ADD COLUMN IF NOT EXISTS source_page_count INTEGER,
  ADD COLUMN IF NOT EXISTS translate_engine VARCHAR(50) DEFAULT 'pdf2zh',
  ADD COLUMN IF NOT EXISTS retry_count INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS started_at TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS completed_at TIMESTAMP WITH TIME ZONE;

-- 2. Indexes for common queries
CREATE INDEX IF NOT EXISTS idx_translations_celery_task
  ON paper_translations(celery_task_id);
CREATE INDEX IF NOT EXISTS idx_translations_status
  ON paper_translations(status);
CREATE INDEX IF NOT EXISTS idx_translations_paper_status
  ON paper_translations(paper_id, status);

-- 3. Comments for documentation
COMMENT ON COLUMN paper_translations.translation_mode IS 'mono = Chinese only; dual = bilingual side-by-side';
COMMENT ON COLUMN paper_translations.celery_task_id IS 'Celery async task ID for tracking / cancellation';
COMMENT ON COLUMN paper_translations.pdf2zh_task_id IS 'PDFMathTranslate internal task ID';
COMMENT ON COLUMN paper_translations.progress_percent IS '0-100 overall progress';
COMMENT ON COLUMN paper_translations.translated_pdf_url IS 'R2 public URL of the translated PDF';
COMMENT ON COLUMN paper_translations.translate_engine IS 'Translation engine identifier (pdf2zh)';
