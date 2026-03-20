-- ============================================
-- 论文全文翻译表 (paper_translations)
-- 用于存储论文的完整翻译结果（段落级中英对照）
-- 创建时间: 2026-02-13
-- ============================================

CREATE TABLE IF NOT EXISTS paper_translations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    paper_id UUID NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'extracting', 'translating', 'completed', 'failed')),
    source_text TEXT,                    -- PyMuPDF / PaddleOCR 提取的原文全文
    translated_text TEXT,                -- AI 翻译后的中文全文
    paragraphs JSONB,                    -- 段落级中英对照 [{en: "...", zh: "..."}, ...]
    model_used TEXT,                     -- 使用的翻译模型名称
    total_chars INTEGER DEFAULT 0,       -- 原文总字符数
    error_message TEXT,                  -- 失败时的错误信息
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- 索引
CREATE UNIQUE INDEX IF NOT EXISTS idx_paper_translations_paper_id
    ON paper_translations(paper_id);

-- 启用 RLS
ALTER TABLE paper_translations ENABLE ROW LEVEL SECURITY;

-- RLS 策略：通过 paper 的 user_id 控制访问
DROP POLICY IF EXISTS "用户可以查看自己论文的翻译" ON paper_translations;
CREATE POLICY "用户可以查看自己论文的翻译" ON paper_translations
    FOR SELECT USING (
        paper_id IN (SELECT id FROM papers WHERE user_id = auth.uid())
    );

-- 服务端可完全操作（用于 Python 服务和后端写入）
DROP POLICY IF EXISTS "服务端可插入翻译" ON paper_translations;
CREATE POLICY "服务端可插入翻译" ON paper_translations
    FOR INSERT WITH CHECK (true);

DROP POLICY IF EXISTS "服务端可更新翻译" ON paper_translations;
CREATE POLICY "服务端可更新翻译" ON paper_translations
    FOR UPDATE USING (true);

DROP POLICY IF EXISTS "服务端可删除翻译" ON paper_translations;
CREATE POLICY "服务端可删除翻译" ON paper_translations
    FOR DELETE USING (true);
