import { getPaperChunksBySections } from '../../../../lib/paper-db';
import { callFastModel, callThinkingModel } from '../../../../lib/llm';
import { getPrompt } from '../../../../lib/prompt-manager';

/**
 * 技能 9: 引用与综述助手 (Citation Helper)
 * 触发场景：用户问"怎么引用这篇论文？"、"给我BibTeX"
 * 模式: Fast（支持切换到 Thinking）
 *
 * 靶向调用区块：Metadata + References
 * 快速找到标题、作者、DOI 等引用所需信息
 */
export async function executeCitationHelper(paperId: string, userId: string, query: string, skillType: string = 'fast') {
    const chunks = await getPaperChunksBySections(paperId, ['Metadata', 'References'], 20000);

    const contextText = chunks?.map(c => `[${c.section_type}]\n${c.content}`).join('\n\n') || '';

    const prompt = getPrompt('citation_helper', {
        query,
        context: contextText.slice(0, 20000)
    });

    const callModel = skillType === 'thinking' ? callThinkingModel : callFastModel;
    const stream = await callModel([{ role: 'user', content: prompt }], { stream: true });
    return stream;
}
