import { getPaperChunks } from '../../../../lib/paper-db';
import { callThinkingModel } from '../../../../lib/llm';

/**
 * 技能 6: 方法论审查 (Methodology Critic)
 * 触发场景：用户问"这篇论文有漏洞吗？"、"局限性是什么？"、"逻辑严谨吗？"
 * 模式: Thinking
 */
export async function executeMethodologyCritic(paperId: string, userId: string, query: string) {
    // 获取方法论和消融实验相关章节
    const chunks = await getPaperChunks(paperId, [
        'Methodology', 'Method', 'Approach', 'Limitation',
        'Ablation', 'Analysis', 'Discussion', 'Related Work'
    ]);
    
    const contextText = chunks?.map(c => `[${c.section_type}]\n${c.content}`).join('\n\n') || '暂无相关内容。';

    const prompt = `
# 任务
用户对论文的方法论或整体逻辑提出质疑，要求进行批判性审查。请以学术审稿人的视角进行客观分析。

# 审查维度
1. **假设合理性**：论文基于的核心假设是否成立？是否有未声明的隐含假设？
2. **方法严谨性**：方法论是否有理论缺陷？推导过程是否严密？
3. **实验充分性**：消融实验是否完整？对照设置是否合理？
4. **论证逻辑**：因果推断是否成立？是否存在循环论证或选择性报告？
5. **边界与局限**：方法适用范围是什么？作者是否诚实披露了局限性？

# 输出要求
- 保持客观、建设性的学术态度
- 对每个维度给出具体分析和实例引用
- 区分"致命缺陷"和"可改进之处"
- 总结整体可信度评级

# 用户问题
${query}

# 参考文本
${contextText.slice(0, 35000)}
`;

    const stream = await callThinkingModel([{ role: 'user', content: prompt }], { stream: true });
    return stream;
}
