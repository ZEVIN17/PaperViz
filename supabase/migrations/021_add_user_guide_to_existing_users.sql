-- ============================================
-- 为现有用户添加使用指南论文
-- 运行此脚本后，所有已有用户都会在"欢迎来到PaperViz"项目中看到使用指南
-- ============================================

-- 为每个已有用户的使用指南项目添加论文（如果还没有的话）
INSERT INTO public.papers (user_id, project_id, title, filename, file_url, status, authors, year)
SELECT 
    p.id AS user_id,
    proj.id AS project_id,
    'PaperViz 使用指南' AS title,
    'PaperViz 使用指南.pdf' AS filename,
    '/papers/PaperViz 使用指南.pdf' AS file_url,
    'ready' AS status,
    'PaperViz Team' AS authors,
    2026 AS year
FROM public.profiles p
JOIN public.projects proj ON proj.user_id = p.id
WHERE proj.title = '欢迎来到PaperViz'
AND NOT EXISTS (
    SELECT 1 FROM public.papers 
    WHERE user_id = p.id 
    AND project_id = proj.id 
    AND title = 'PaperViz 使用指南'
);

-- 显示添加结果
SELECT 
    '已添加使用指南的用户数' AS description,
    COUNT(*) AS count
FROM public.papers
WHERE title = 'PaperViz 使用指南';

SELECT '✅ 现有用户使用指南添加完成' AS status;
