import { getPaperChunks } from '../../../../lib/paper-db';
import { callFastModel } from '../../../../lib/llm';

/**
 * 技能 2: 实验结论速查 (Results Snapshot)
 * 触发场景：用户问"效果怎么样？"、"SOTA了吗？"、"实验结果表明了什么？"
 * 模式: Fast
 */
export async function executeResultsSnapshot(paperId: string, userId: string, query: string) {
    // 获取实验相关章节
    const chunks = await getPaperChunks(paperId, [
        'Experiments', 'Results', 'Evaluation', 'Performance', 
        'Ablation', 'Comparison', 'Benchmark', 'Metrics'
    ]);
    
    const contextText = chunks?.map(c => `[${c.section_type}]\n${c.content}`).join('\n\n') || '暂无实验数据。';

    const prompt = `
# 任务
用户询问论文的实验结果和性能表现。请从实验章节提取关键结论，用简洁的方式回答。

# 输出要求
1. 明确指出主要性能指标和数值
2. 说明是否达到SOTA或相比基线的提升幅度
3. 列出关键数据集和实验设置
4. 用 bullet points 格式，控制在200字以内

# 用户问题
${query}

# 参考文本（实验章节）
${contextText.slice(0, 25000)}
`;

    const stream = await callFastModel([{ role: 'user', content: prompt }], { stream: true });
    return stream;
}
