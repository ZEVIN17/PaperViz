import { getPaperChunksBySections } from '../../../../lib/paper-db';
import { callThinkingModel } from '../../../../lib/llm';
import { getPrompt } from '../../../../lib/prompt-manager';

/**
 * 技能 1: 核心贡献提取 (Contribution Extractor)
 * 触发场景：用户问"这篇文章讲了什么？"、"核心贡献？"、"TL;DR"
 * 模式: 强制 Thinking (深度思考，保证初次见面的高质量总结)
 *
 * 靶向调用区块：Metadata(全) + Introduction(全) + Methodology(略读) + Results(全) + Discussion(全) + Conclusion(全)
 */
export async function executeContributionExtractor(paperId: string, userId: string, query: string, skillType: string = 'thinking') {
    // 1. 获取不需要降权的核心区块
    const coreChunks = await getPaperChunksBySections(paperId, ['Metadata', 'Introduction', 'Results', 'Discussion', 'Conclusion'], 20000);

    // 2. 单独获取 Methodology，用于"略读"（大幅降权截断，只看开头部分了解其架构大纲）
    const methodChunks = await getPaperChunksBySections(paperId, ['Methodology'], 3000);

    // 组合并按在原论文中的顺序排序
    const allChunks = [...coreChunks, ...methodChunks].sort((a: any, b: any) => (a.chunk_index || 0) - (b.chunk_index || 0));

    const contextText = allChunks?.map(c => `[Page ${c.page_nums?.[0] || '?'} | ${c.section_type}]\n${c.content}`).join('\n\n') || '该论文尚无有效文本。';

    const prompt = getPrompt('contribution_extractor', {
        query,
        context: contextText
    });

    // 强制使用 Thinking 模型，不管 Router 怎么分发
    const stream = await callThinkingModel([{ role: 'user', content: prompt }], { stream: true });
    return stream;
}
