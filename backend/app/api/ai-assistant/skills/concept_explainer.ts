import { getPaperChunks } from '../../../../lib/paper-db';
import { callFastModel } from '../../../../lib/llm';

export async function executeConceptExplainer(paperId: string, userId: string, query: string, entity: string) {
    const chunks = await getPaperChunks(paperId, ['Abstract', 'Introduction', 'Related Work', 'General', 'Background', 'Method']);
    const contextText = chunks?.map(c => `[${c.section_type}]\n${c.content}`).join('\n\n') || '无参考内容。';

    const prompt = `
# 任务
用户遇到了不懂的概念或术语，请你结合论文上下文为其解释。
# 概念实体
${entity || '未指明具体概念，请根据用户问题判断'}
# 用户问题
${query}
# 参考文本
${contextText.slice(0, 20000)}
    `;

    const stream = await callFastModel([{ role: 'user', content: prompt }], { stream: true });
    return stream;
}
