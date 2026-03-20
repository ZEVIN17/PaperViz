-- 用户反馈表
-- 用于存储用户的系统问题反馈、体验建议等

CREATE TABLE IF NOT EXISTS user_feedback (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    
    -- 反馈内容
    feedback_type VARCHAR(50) NOT NULL, -- 'bug_report' | 'feature_request' | 'experience' | 'other'
    title VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    
    -- 附件图片（最多5张）
    images JSONB DEFAULT '[]',
    
    -- 状态跟踪
    status VARCHAR(20) DEFAULT 'pending', -- 'pending' | 'reviewed' | 'resolved' | 'rejected'
    admin_notes TEXT,
    
    -- 元数据
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 添加索引
CREATE INDEX idx_user_feedback_user_id ON user_feedback(user_id);
CREATE INDEX idx_user_feedback_status ON user_feedback(status);
CREATE INDEX idx_user_feedback_created_at ON user_feedback(created_at DESC);

-- 启用 RLS
ALTER TABLE user_feedback ENABLE ROW LEVEL SECURITY;

-- 用户只能查看和创建自己的反馈
CREATE POLICY "Users can view own feedback" ON user_feedback
    FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can create feedback" ON user_feedback
    FOR INSERT WITH CHECK (auth.uid() = user_id);

-- 管理员可以查看所有反馈（需要通过后端 API 验证管理员角色）
