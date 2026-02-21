import { getPaperChunks } from '../../../../lib/paper-db';
import { callThinkingModel } from '../../../../lib/llm';

/**
 * 技能 8: 代码复现提示词生成器 (Code Prompt Engineer)
 * 触发场景：用户说"帮我写代码复现提示词"、"如何用PyTorch实现这个方法？"
 * 模式: Thinking
 */
export async function executeCodePromptEngineer(paperId: string, userId: string, query: string) {
    // 获取方法论和实验相关章节
    const chunks = await getPaperChunks(paperId, [
        'Methodology', 'Method', 'Approach', 'Model', 'Architecture',
        'Algorithm', 'Implementation', 'Experiments', 'Hyperparameters'
    ]);
    
    const contextText = chunks?.map(c => `[${c.section_type}]\n${c.content}`).join('\n\n') || '暂无相关内容。';

    const prompt = `
# 任务
用户希望基于这篇论文的方法，生成一段高质量的代码复现提示词（System Prompt）。
这个提示词将被用于向Cursor、ChatGPT或Claude等AI编程助手请求生成可运行的代码实现。

# 输入分析要求
1. **模型架构**：提取网络结构、层类型、连接方式
2. **算法流程**：提取前向传播、损失计算、反向传播的伪代码或数学描述
3. **关键公式**：识别核心数学运算，如注意力计算、归一化、激活函数
4. **超参数**：提取学习率、批量大小、优化器设置、正则化参数
5. **数据预处理**：输入格式、数据增强、归一化方式
6. **评估指标**：准确率、F1、BLEU等评价标准

# 输出格式
生成一段结构化的System Prompt，格式如下：

\`\`\`markdown
# Role
You are an expert AI/ML engineer specializing in deep learning implementation.

# Task
Implement the [Model Name] architecture based on the paper description.

# Algorithm Details (Extracted from Paper)
1. **Input**: [Input dimensions and format]
2. **Architecture**: [Layer-by-layer description]
3. **Key Operation**: [Mathematical formula in LaTeX]
4. **Loss Function**: [Loss description]
5. **Training Setup**: [Hyperparameters]

# Implementation Requirements
- Use PyTorch/TensorFlow/JAX
- Include proper initialization
- Add comments explaining key steps
- Ensure reproducibility with fixed seeds
- Handle edge cases (batch size 1, empty inputs, etc.)

# User Instruction
Please implement this in [PyTorch/TensorFlow] with clean, production-ready code.
\`\`\`

# 用户请求
${query}

# 参考文本（方法论与实验部分）
${contextText.slice(0, 40000)}
`;

    const stream = await callThinkingModel([{ role: 'user', content: prompt }], { stream: true });
    return stream;
}
