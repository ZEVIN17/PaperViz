-- 为 paper_translations 表添加 immersive_pdf_url 列
-- 用于存储沉浸式翻译生成的 PDF 文件 URL
-- 执行方式：在 Supabase SQL Editor 中运行此脚本

ALTER TABLE paper_translations
ADD COLUMN IF NOT EXISTS immersive_pdf_url TEXT DEFAULT '';

-- 添加注释
COMMENT ON COLUMN paper_translations.immersive_pdf_url IS '沉浸式翻译 PDF 的 R2 公开 URL';
