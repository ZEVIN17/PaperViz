-- ============================================
-- 020: 添加使用指南论文到新用户欢迎项目
-- 为每个新用户自动添加 PaperViz 使用指南
-- ============================================

-- 修改用户注册触发器：添加使用指南论文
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

    -- 4. 创建使用指南论文 "PaperViz 使用指南"
    INSERT INTO public.papers (user_id, project_id, title, filename, file_url, status, authors, year)
    VALUES (
        NEW.id,
        project_id,
        'PaperViz 使用指南',
        'PaperViz 使用指南.pdf',
        '/papers/PaperViz 使用指南.pdf',
        'ready',
        'PaperViz Team',
        2026
    );

    -- 5. 创建欢迎通知
    INSERT INTO public.notifications (user_id, title, content, type)
    VALUES (
        NEW.id,
        '欢迎加入 PaperViz 🎉',
        '感谢您注册 PaperViz！我们为您准备了一篇示范论文「Attention Is All You Need」和「PaperViz 使用指南」，您可以在首页项目中找到它们。点击论文即可进入沉浸式阅读模式，体验智能伴读、全文翻译、标注笔记等核心功能。祝您研读愉快！',
        'welcome'
    );

    -- 6. 系统更新通知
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

SELECT '✅ 020: 使用指南论文已添加到新用户欢迎项目' AS status;
