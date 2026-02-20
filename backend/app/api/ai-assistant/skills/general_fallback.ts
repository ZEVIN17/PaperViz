import { getPaperChunks } from '../../../../lib/paper-db';
import { callThinkingModel } from '../../../../lib/llm';

export async function executeGeneralFallback(paperId: string, userId: string, query: string) {
    const chunks = await getPaperChunks(paperId, ['Abstract', 'Introduction', 'Methodology', 'Experiments', 'Results', 'Conclusion', 'General']);
    const contextText = chunks?.map(c => c.content).join('\n\n') || '';

    const prompt = `
你是一个专业的学术论文助手。这是一个未被命中特定技能的复杂或开放性问题。
请基于这篇论文的内容详细解答，并组织清晰的逻辑。
# 用户问题
${query}
# 参考原文片段
${contextText.slice(0, 30000)}
    `;

    const stream = await callThinkingModel([{ role: 'user', content: prompt }], { stream: true });
    return stream;
}
