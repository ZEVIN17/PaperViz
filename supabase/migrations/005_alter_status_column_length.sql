-- 修改 paper_translations 表 status 列长度
-- 原有长度 VARCHAR(10) 不足以存储 'translating'(11) 和 'generating_pdf'(14)
-- 将其修改为 TEXT 或 VARCHAR(50)

ALTER TABLE paper_translations
ALTER COLUMN status TYPE VARCHAR(50);
