-- ============================================
-- 高风险修复：添加高频查询联合索引
-- 论文按用户和时间筛选的高效查询
-- ============================================

-- papers 表：用户论文列表查询 (user_id + created_at)
CREATE INDEX IF NOT EXISTS idx_papers_user_created 
ON papers(user_id, created_at DESC);

-- papers 表：用户论文状态查询 (user_id + status)
CREATE INDEX IF NOT EXISTS idx_papers_user_status 
ON papers(user_id, status);

-- notes 表：用户笔记查询 (user_id + paper_id)
CREATE INDEX IF NOT EXISTS idx_notes_user_paper 
ON notes(user_id, paper_id);

-- highlights 表：用户高亮查询 (user_id + paper_id)
CREATE INDEX IF NOT EXISTS idx_highlights_user_paper 
ON highlights(user_id, paper_id);

-- ai_chat_sessions 表：用户会话查询 (user_id + created_at)
CREATE INDEX IF NOT EXISTS idx_chat_sessions_user_created 
ON ai_chat_sessions(user_id, created_at DESC);

-- ============================================
-- 完成
-- ============================================
