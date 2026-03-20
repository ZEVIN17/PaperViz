-- 为 papers 表添加原文PDF文件大小字段
ALTER TABLE papers 
ADD COLUMN IF NOT EXISTS file_size BIGINT DEFAULT 0;

COMMENT ON COLUMN papers.file_size IS '原文PDF文件的字节大小';

-- 为 paper_translations 表添加翻译文件大小字段
ALTER TABLE paper_translations 
ADD COLUMN IF NOT EXISTS translated_file_size BIGINT DEFAULT 0;

COMMENT ON COLUMN paper_translations.translated_file_size IS '翻译后PDF文件的字节大小';
