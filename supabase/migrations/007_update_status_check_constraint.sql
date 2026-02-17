-- ============================================
-- Migration 007: Update status CHECK constraint
-- The old constraint only allowed: pending, extracting, translating, completed, failed
-- New pdf2zh_next 2.0 pipeline uses: queued, downloading, translating, uploading, completed, failed, cancelled
-- ============================================

-- Drop the old restrictive CHECK constraint
ALTER TABLE paper_translations DROP CONSTRAINT IF EXISTS paper_translations_status_check;

-- Add updated CHECK constraint with all valid statuses
ALTER TABLE paper_translations ADD CONSTRAINT paper_translations_status_check
    CHECK (status IN (
        'pending',       -- legacy
        'extracting',    -- legacy
        'queued',        -- new: task queued in Celery
        'downloading',   -- new: downloading PDF from R2
        'translating',   -- translating via pdf2zh_next
        'uploading',     -- new: uploading result to R2
        'completed',     -- done
        'failed',        -- error
        'cancelled'      -- user cancelled
    ));
