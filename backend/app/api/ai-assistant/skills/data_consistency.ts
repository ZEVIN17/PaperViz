import { getPaperChunksBySections, getPaperFigures } from '../../../../lib/paper-db';
import { callThinkingModel } from '../../../../lib/llm';
import { getPrompt } from '../../../../lib/prompt-manager';

/**
 * 技能 7: 数据一致性检查 (Data Consistency)
 * 触发场景：用户问"表格和正文数据一致吗？"、"是否有数据矛盾？"
 * 模式: Thinking
 *
 * 靶向调用区块：Results + Settings_Data + Appendix
 * 将含有大量数字的实验区块 + 图表元信息同时交给 Thinking 模型交叉校验
 */
export async function executeDataConsistency(paperId: string, userId: string, query: string) {
    // 获取包含数据和指标的核心区块
    const chunks = await getPaperChunksBySections(paperId, ['Results', 'Settings_Data', 'Appendix'], 25000);

    // 获取所有图表
    const figures = await getPaperFigures(paperId);

    const contextText = chunks?.map(c => `[${c.section_type}]\n${c.content}`).join('\n\n') || '暂无实验数据。';

    // 构建图表信息
    const figureInfo = figures?.map(f => {
        return `图表: ${f.figure_type || 'figure'} - ${f.caption || '无标题'}\n上下文: ${f.context_text || '无'}\n`;
    }).join('\n---\n') || '暂无图表信息。';

    const prompt = getPrompt('data_consistency', {
        query,
        context: contextText.slice(0, 25000),
        figureInfo: figureInfo.slice(0, 10000)
    });

    const stream = await callThinkingModel([{ role: 'user', content: prompt }], { stream: true });
    return stream;
}
