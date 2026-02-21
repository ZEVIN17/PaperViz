import { getPaperChunksBySections } from '../../../../lib/paper-db';
import { callThinkingModel } from '../../../../lib/llm';
import { getPrompt } from '../../../../lib/prompt-manager';

/**
 * 技能 4: 上下文公式推导 (Contextual Math Decoder)
 * 触发场景：用户问公式推导、变量含义、损失函数设计
 * 模式: Thinking
 *
 * 靶向调用区块：Methodology + Appendix
 * 这两个板块是数学符号定义和推导证明最密集的区域
 */
export async function executeContextualMathDecoder(paperId: string, userId: string, query: string) {
    const chunks = await getPaperChunksBySections(paperId, ['Methodology', 'Appendix'], 30000);

    const contextText = chunks?.map(c => `[${c.section_type}]\n${c.content}`).join('\n\n') || '暂无方法论内容。';

    const prompt = getPrompt('contextual_math_decoder', {
        query,
        context: contextText.slice(0, 30000)
    });

    const stream = await callThinkingModel([{ role: 'user', content: prompt }], { stream: true });
    return stream;
}
