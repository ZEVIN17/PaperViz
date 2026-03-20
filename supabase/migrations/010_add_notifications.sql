-- ============================================
-- 010: 站内信（通知）表
-- 为通知中心提供数据支持
-- ============================================

-- 创建 notifications 表
CREATE TABLE IF NOT EXISTS notifications (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    title TEXT NOT NULL,                    -- 通知标题
    content TEXT NOT NULL DEFAULT '',       -- 通知正文（支持较长内容）
    type TEXT NOT NULL DEFAULT 'system'     -- 类型：system / update / welcome
        CHECK (type IN ('system', 'update', 'welcome')),
    is_read BOOLEAN NOT NULL DEFAULT FALSE, -- 是否已读
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_created_at ON notifications(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_is_read ON notifications(user_id, is_read);

-- ============================================
-- RLS 策略
-- ============================================
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

-- 用户只能查看自己的通知
DROP POLICY IF EXISTS "用户可以查看自己的通知" ON notifications;
CREATE POLICY "用户可以查看自己的通知" ON notifications
    FOR SELECT USING (auth.uid() = user_id);

-- 用户只能更新自己的通知（标记已读）
DROP POLICY IF EXISTS "用户可以更新自己的通知" ON notifications;
CREATE POLICY "用户可以更新自己的通知" ON notifications
    FOR UPDATE USING (auth.uid() = user_id);

-- 服务角色可以完全管理通知（用于触发器和管理员操作）
DROP POLICY IF EXISTS "服务角色可以管理通知" ON notifications;
CREATE POLICY "服务角色可以管理通知" ON notifications
    FOR ALL USING (auth.role() = 'service_role');

-- ============================================
-- 修改用户注册触发器：新用户自动获得欢迎通知
-- ============================================
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    project_id UUID;
    paper_id UUID;
BEGIN
    -- 1. 创建 User Profile
    INSERT INTO public.profiles (id, display_name)
    VALUES (
        NEW.id,
        COALESCE(NEW.raw_user_meta_data->>'full_name', 'Researcher')
    )
    ON CONFLICT (id) DO NOTHING;

    -- 2. 创建默认项目 "欢迎来到PaperViz"
    INSERT INTO public.projects (user_id, title, subtitle, color)
    VALUES (NEW.id, '欢迎来到PaperViz', '快速上手指南', '#782F2F')
    RETURNING id INTO project_id;

    -- 3. 创建 Demo 论文 "Attention Is All You Need"
    INSERT INTO public.papers (user_id, project_id, title, filename, file_url, status, authors, year)
    VALUES (
        NEW.id,
        project_id,
        'Attention Is All You Need',
        'Attention is all you need.pdf',
        '/papers/Attention is all you need.pdf',
        'ready',
        'Ashish Vaswani, Noam Shazeer, Niki Parmar, et al.',
        2017
    )
    RETURNING id INTO paper_id;

    -- 4. 创建欢迎通知
    INSERT INTO public.notifications (user_id, title, content, type)
    VALUES (
        NEW.id,
        '欢迎加入 PaperViz 🎉',
        '感谢您注册 PaperViz！我们为您准备了一篇示范论文「Attention Is All You Need」，您可以在首页项目中找到它。点击论文即可进入沉浸式阅读模式，体验智能伴读、全文翻译、标注笔记等核心功能。祝您研读愉快！',
        'welcome'
    );

    -- 5. 系统更新通知
    INSERT INTO public.notifications (user_id, title, content, type)
    VALUES (
        NEW.id,
        '系统更新 — Beta 2.0 上线',
        'PaperViz 已更新至 Beta 2.0 版本。本次更新包含：全文 PDF 翻译功能（支持中英双语）、智能伴读助手升级、灵感便笺与标注系统优化。如有任何反馈，欢迎联系我们。',
        'update'
    );

    RETURN NEW;
END;
$$;

SELECT '✅ 010: notifications 表创建完成，用户注册触发器已更新' AS status;
