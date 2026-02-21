import { getPaperChunks } from '../../../../lib/paper-db';
import { callFastModel } from '../../../../lib/llm';

/**
 * 技能 10: 笔记整理师 (Note Synthesizer)
 * 触发场景：用户说"帮我整理笔记"、"提炼金句和知识点"、"生成阅读大纲"
 * 模式: Fast
 */
export async function executeNoteSynthesizer(paperId: string, userId: string, query: string) {
    // 获取全文或指定章节
    const chunks = await getPaperChunks(paperId, [
        'Title', 'Abstract', 'Introduction', 'Methodology', 'Method',
        'Experiments', 'Results', 'Conclusion', 'General'
    ]);
    
    const contextText = chunks?.map(c => `[${c.section_type}]\n${c.content}`).join('\n\n') || '';

    const prompt = `
# 任务
用户希望整理这篇论文的阅读笔记，提炼核心知识点和金句。请生成一份结构化的阅读笔记。

# 输出格式

## 📌 论文速览卡
- **标题**：
- **核心贡献一句话总结**（50字内）：
- **创新点**（2-3个bullet points）：

## 🎯 核心知识点
按论文结构梳理，每个知识点包含：
- 概念定义
- 关键公式/算法（如有）
- 直观理解/比喻

## 💡 启发性金句
摘录论文中3-5句最具启发性的表述，并附简短解读：
- "原文引用" → 解读：这句话为什么重要/如何理解

## 🔗 与其他工作的关联
- 本文方法基于哪些前置工作？
- 后续有哪些工作在此基础上发展？

## ❓ 待深入问题
列出阅读过程中产生的值得进一步思考的问题（2-3个）

## 📝 个人心得区
【留白，供用户填写】

# 用户请求
${query}

# 参考文本
${contextText.slice(0, 40000)}
`;

    const stream = await callFastModel([{ role: 'user', content: prompt }], { stream: true });
    return stream;
}
