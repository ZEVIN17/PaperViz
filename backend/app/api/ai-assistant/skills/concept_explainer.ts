import { getPaperChunksBySections } from '../../../../lib/paper-db';
import { callFastModel, callThinkingModel } from '../../../../lib/llm';
import { getPrompt } from '../../../../lib/prompt-manager';

/**
 * 技能 5: 术语/概念百科 (Concept Explainer)
 * 触发场景：用户问"什么是XX？"、"这里的XX是指什么？"
 * 模式: Fast（支持切换到 Thinking）
 *
 * 靶向调用区块：Introduction + Related_Work + Methodology
 * 从背景知识和前人工作中寻找术语的上下文定义
 */
export async function executeConceptExplainer(paperId: string, userId: string, query: string, entity: string, skillType: string = 'fast') {
    const chunks = await getPaperChunksBySections(paperId, ['Introduction', 'Related_Work', 'Methodology'], 20000);

    const contextText = chunks?.map(c => `[${c.section_type}]\n${c.content}`).join('\n\n') || '无参考内容。';

    const prompt = getPrompt('concept_explainer', {
        entity: entity || '未指明具体概念，请根据用户问题判断',
        query,
        context: contextText.slice(0, 20000)
    });

    const callModel = skillType === 'thinking' ? callThinkingModel : callFastModel;
    const stream = await callModel([{ role: 'user', content: prompt }], { stream: true });
    return stream;
}
