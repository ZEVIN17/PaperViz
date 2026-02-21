import { getPaperChunks } from '../../../../lib/paper-db';
import { callThinkingModel } from '../../../../lib/llm';

/**
 * 技能 4: 上下文公式推导 (Contextual Math Decoder)
 * 触发场景：用户问公式推导、变量含义、损失函数设计原理
 * 模式: Thinking
 */
export async function executeContextualMathDecoder(paperId: string, userId: string, query: string) {
    // 获取方法论相关章节，公式通常在Methodology或Approach章节
    const chunks = await getPaperChunks(paperId, [
        'Methodology', 'Method', 'Approach', 'Model', 'Architecture',
        'Formulation', 'Problem', 'Optimization', 'Training'
    ]);
    
    const contextText = chunks?.map(c => `[${c.section_type}]\n${c.content}`).join('\n\n') || '暂无方法论内容。';

    const prompt = `
# 任务
用户询问关于论文中的数学公式、推导过程或变量定义。请结合论文上下文进行详细解释。

# 分析要求
1. 识别用户问题中涉及的公式、符号或数学表达式
2. 解释每个变量的具体含义和维度
3. 说明公式的设计动机和物理/数学意义
4. 如果有推导过程，逐步解释关键步骤
5. 联系论文中的具体应用场景

# 输出格式
- 使用 LaTeX 格式渲染公式
- 分层次组织：公式陈述 → 变量解释 → 推导/动机 → 应用场景

# 用户问题
${query}

# 参考文本（方法论章节，包含公式定义）
${contextText.slice(0, 30000)}
`;

    const stream = await callThinkingModel([{ role: 'user', content: prompt }], { stream: true });
    return stream;
}
