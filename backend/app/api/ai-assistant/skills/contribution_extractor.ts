import { getPaperChunks } from '../../../../lib/paper-db';
import { callFastModel } from '../../../../lib/llm';

export async function executeContributionExtractor(paperId: string, userId: string, query: string) {
    const chunks = await getPaperChunks(paperId, ['Abstract', 'Introduction', 'Conclusion', 'Summary', 'General']);
    const contextText = chunks?.map(c => `[${c.section_type}]\n${c.content}`).join('\n\n') || '该论文尚无有效文本。';

    const prompt = `
# 任务
结合用户上传论文的摘要和结论，提取 3 个核心 Bullet Points。
# 规则
1. 字数尽量精简，条理清晰。
2. 必须包含：核心问题、解决方法、关键成果。
# 用户问题
${query}
# 参考文本
${contextText.slice(0, 20000)}
    `;

    const stream = await callFastModel([{ role: 'user', content: prompt }], { stream: true });
    return stream;
}
