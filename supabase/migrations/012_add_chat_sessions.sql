-- ============================================
-- PaperViz AI 阅读助手第一阶段：聊天会话持久化设计
-- ============================================

CREATE TABLE IF NOT EXISTS ai_chat_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    paper_id UUID NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    title VARCHAR(255) NOT NULL,
    preview TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chat_sessions_paper_user ON ai_chat_sessions(paper_id, user_id);

CREATE TABLE IF NOT EXISTS ai_chat_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL REFERENCES ai_chat_sessions(id) ON DELETE CASCADE,
    role VARCHAR(50) NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON ai_chat_messages(session_id);

-- 行级安全策略 (RLS)
ALTER TABLE ai_chat_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_chat_messages ENABLE ROW LEVEL SECURITY;

-- ai_chat_sessions RLS
DROP POLICY IF EXISTS "User can view own chat sessions" ON ai_chat_sessions;
CREATE POLICY "User can view own chat sessions" ON ai_chat_sessions
    FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "User can insert own chat sessions" ON ai_chat_sessions;
CREATE POLICY "User can insert own chat sessions" ON ai_chat_sessions
    FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "User can update own chat sessions" ON ai_chat_sessions;
CREATE POLICY "User can update own chat sessions" ON ai_chat_sessions
    FOR UPDATE USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "User can delete own chat sessions" ON ai_chat_sessions;
CREATE POLICY "User can delete own chat sessions" ON ai_chat_sessions
    FOR DELETE USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Service role can manage chat sessions" ON ai_chat_sessions;
CREATE POLICY "Service role can manage chat sessions" ON ai_chat_sessions
    FOR ALL USING (auth.role() = 'service_role');


-- ai_chat_messages RLS
DROP POLICY IF EXISTS "User can view own chat messages" ON ai_chat_messages;
CREATE POLICY "User can view own chat messages" ON ai_chat_messages
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM ai_chat_sessions
            WHERE ai_chat_sessions.id = ai_chat_messages.session_id
            AND ai_chat_sessions.user_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "User can insert own chat messages" ON ai_chat_messages;
CREATE POLICY "User can insert own chat messages" ON ai_chat_messages
    FOR INSERT WITH CHECK (
        EXISTS (
            SELECT 1 FROM ai_chat_sessions
            WHERE ai_chat_sessions.id = ai_chat_messages.session_id
            AND ai_chat_sessions.user_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "Service role can manage chat messages" ON ai_chat_messages;
CREATE POLICY "Service role can manage chat messages" ON ai_chat_messages
    FOR ALL USING (auth.role() = 'service_role');


-- 更新时间触发器
DROP TRIGGER IF EXISTS update_ai_chat_sessions_updated_at ON ai_chat_sessions;
CREATE TRIGGER update_ai_chat_sessions_updated_at
    BEFORE UPDATE ON ai_chat_sessions
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

SELECT '✅ AI助手会话及消息表结构创建完成' AS status;
