import { getPaperChunks, getPaperFigures } from '../../../../lib/paper-db';
import { callThinkingModel } from '../../../../lib/llm';

/**
 * 技能 7: 数据一致性检查 (Data Consistency)
 * 触发场景：用户问"表格和正文数据是否一致？"、"是否有数据矛盾？"
 * 模式: Thinking
 */
export async function executeDataConsistency(paperId: string, userId: string, query: string) {
    // 获取实验结果相关文本
    const chunks = await getPaperChunks(paperId, [
        'Experiments', 'Results', 'Evaluation', 'Ablation', 'Comparison'
    ]);
    
    // 获取所有图表
    const figures = await getPaperFigures(paperId);
    
    const contextText = chunks?.map(c => `[${c.section_type}]\n${c.content}`).join('\n\n') || '暂无实验数据。';
    
    // 构建图表信息
    const figureInfo = figures?.map(f => {
        return `图表: ${f.figure_type || 'figure'} - ${f.caption || '无标题'}\n上下文: ${f.context_text || '无'}\n`;
    }).join('\n---\n') || '暂无图表信息。';

    const prompt = `
# 任务
用户怀疑论文中的数据存在不一致或矛盾，要求进行数据一致性审查。请对比正文描述、表格数据和图表信息。

# 检查维度
1. **数值一致性**：正文中声称的数值（如"提升5%"）是否与表格/图表中的实际数据一致？
2. **单位一致性**：所有数据单位是否统一、标注清晰？
3. **统计显著性**：声称的"显著性差异"是否有统计检验支持？
4. **图表-文本对应**：图表标题、坐标轴标签是否与正文描述一致？
5. **消融实验逻辑**：各消融实验的结果是否自洽？

# 输出要求
- 逐条列出发现的一致点和不一致点
- 对于不一致点，给出具体的位置引用（"正文第X段说...，但表Y显示..."）
- 评估不一致的严重程度（轻微笔误/数据错误/逻辑矛盾）
- 给出整体可信度评价

# 用户问题
${query}

# 参考文本（实验结果部分）
${contextText.slice(0, 25000)}

# 图表信息
${figureInfo.slice(0, 10000)}
`;

    const stream = await callThinkingModel([{ role: 'user', content: prompt }], { stream: true });
    return stream;
}
