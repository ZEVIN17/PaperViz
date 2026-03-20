-- ============================================
-- PaperViz AI 阅读助手增强：补齐与技术方案的差异
-- 涉及：paper_chunks、paper_figures 字段补充与索引优化
-- ============================================

-- 1. 为 paper_chunks 补充 page_nums 字段（页码数组，用于前端跳转锚点）
ALTER TABLE paper_chunks ADD COLUMN IF NOT EXISTS page_nums INTEGER[];

-- 2. 为 paper_figures 补充 context_text 和 r2_url 字段
-- context_text: 文中提及该图片的周边文本（由解析器提取）
-- r2_url: 存储在 Cloudflare R2 的访问链接（与 image_url 互为冗余备份）
ALTER TABLE paper_figures ADD COLUMN IF NOT EXISTS context_text TEXT;
ALTER TABLE paper_figures ADD COLUMN IF NOT EXISTS r2_url TEXT;

-- 3. 为 paper_figures 创建 (paper_id, page_num) 联合索引，加速意图匹配查询
CREATE INDEX IF NOT EXISTS idx_paper_figures_paper_page ON paper_figures(paper_id, page_num);

SELECT '✅ AI助手增强迁移完成：paper_chunks.page_nums、paper_figures.context_text/r2_url 已补齐' AS status;
