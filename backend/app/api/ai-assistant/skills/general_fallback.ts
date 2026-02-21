import { getPaperChunksBySections } from '../../../../lib/paper-db';
import { callThinkingModel } from '../../../../lib/llm';
import { getPrompt } from '../../../../lib/prompt-manager';

/**
 * 技能 11: 开放域全文问答兜底 (General QA Fallback)
 * 触发场景：用户的提问无法匹配到任何预设技能，或 Router 置信度过低
 * 模式: Thinking（强制使用深度推理保证泛化能力）
 *
 * 靶向调用区块：全文所有区块（General 通配）
 * 向 Thinking 模型提供尽可能完整的论文内容
 */
export async function executeGeneralFallback(paperId: string, userId: string, query: string) {
    // 兜底模式：拉取全文，使用 General 通配符触发全量返回
    const chunks = await getPaperChunksBySections(
        paperId,
        ['General'],  // General 在 paper-db 中触发全量返回
        30000
    );

    const contextText = chunks?.map(c => `[Page ${c.page_nums?.[0] || '?'} | ${c.section_type}]\n${c.content}`).join('\n\n') || '';

    // 万字截断策略：均分头部和尾部
    let finalContext = contextText;
    if (finalContext.length > 30000) {
        finalContext = finalContext.slice(0, 15000) + '\n\n...[内容省略]...\n\n' + finalContext.slice(-15000);
    }

    const prompt = getPrompt('general_fallback', {
        query,
        context: finalContext
    });

    const stream = await callThinkingModel([{ role: 'user', content: prompt }], { stream: true });
    return stream;
}
