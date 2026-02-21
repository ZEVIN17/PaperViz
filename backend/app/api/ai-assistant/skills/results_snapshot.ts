import { getPaperChunksBySections } from '../../../../lib/paper-db';
import { callFastModel, callThinkingModel } from '../../../../lib/llm';
import { getPrompt } from '../../../../lib/prompt-manager';

/**
 * 技能 2: 实验结论速查 (Results Snapshot)
 * 触发场景：用户问"效果怎么样？"、"SOTA了吗？"、"实验结果？"
 * 模式: Fast（支持切换到 Thinking）
 *
 * 靶向调用区块：Results + Settings_Data + Conclusion
 * 略过长篇方法论，直击性能指标和对比数据
 */
export async function executeResultsSnapshot(paperId: string, userId: string, query: string, skillType: string = 'fast') {
    const chunks = await getPaperChunksBySections(paperId, ['Results', 'Settings_Data', 'Conclusion'], 25000);

    const contextText = chunks?.map(c => `[${c.section_type}]\n${c.content}`).join('\n\n') || '暂无实验数据。';

    const prompt = getPrompt('results_snapshot', {
        query,
        context: contextText.slice(0, 25000)
    });

    const callModel = skillType === 'thinking' ? callThinkingModel : callFastModel;
    const stream = await callModel([{ role: 'user', content: prompt }], { stream: true });
    return stream;
}
