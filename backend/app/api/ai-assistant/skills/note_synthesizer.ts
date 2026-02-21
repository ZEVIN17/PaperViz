import { getPaperChunksBySections } from '../../../../lib/paper-db';
import { callFastModel, callThinkingModel } from '../../../../lib/llm';
import { getPrompt } from '../../../../lib/prompt-manager';

/**
 * 技能 10: 笔记整理师 (Note Synthesizer)
 * 触发场景：用户说"帮我整理笔记"、"提炼金句"、"生成阅读大纲"
 * 模式: Fast（支持切换到 Thinking）
 *
 * 靶向调用区块：全文主体（Metadata + Introduction + Methodology + Results + Conclusion）
 * 为生成结构化笔记，需要跨区块综合归纳
 */
export async function executeNoteSynthesizer(paperId: string, userId: string, query: string, skillType: string = 'fast') {
    // 笔记整理需要全域视角，拉取主体区块
    const chunks = await getPaperChunksBySections(
        paperId,
        ['Metadata', 'Introduction', 'Methodology', 'Results', 'Discussion', 'Conclusion'],
        40000
    );

    const contextText = chunks?.map(c => `[${c.section_type}]\n${c.content}`).join('\n\n') || '';

    const prompt = getPrompt('note_synthesizer', {
        query,
        context: contextText.slice(0, 40000)
    });

    const callModel = skillType === 'thinking' ? callThinkingModel : callFastModel;
    const stream = await callModel([{ role: 'user', content: prompt }], { stream: true });
    return stream;
}
