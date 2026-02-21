import { getPaperChunksBySections } from '../../../../lib/paper-db';
import { callThinkingModel } from '../../../../lib/llm';
import { getPrompt } from '../../../../lib/prompt-manager';

/**
 * 技能 6: 方法论审查 (Methodology Critic)
 * 触发场景：用户问"这篇论文有漏洞吗？"、"局限性是什么？"
 * 模式: Thinking
 *
 * 靶向调用区块：Methodology + Ablation_Study + Discussion
 * 将方法、消融实验和作者自述的局限性同时提供给大模型审查
 */
export async function executeMethodologyCritic(paperId: string, userId: string, query: string) {
    const chunks = await getPaperChunksBySections(paperId, ['Methodology', 'Ablation_Study', 'Discussion'], 35000);

    const contextText = chunks?.map(c => `[${c.section_type}]\n${c.content}`).join('\n\n') || '暂无相关内容。';

    const prompt = getPrompt('methodology_critic', {
        query,
        context: contextText.slice(0, 35000)
    });

    const stream = await callThinkingModel([{ role: 'user', content: prompt }], { stream: true });
    return stream;
}
