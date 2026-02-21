import { getPaperChunksBySections } from '../../../../lib/paper-db';
import { callThinkingModel } from '../../../../lib/llm';
import { getPrompt } from '../../../../lib/prompt-manager';

/**
 * 技能 8: 代码复现提示词生成器 (Code Prompt Engineer)
 * 触发场景：用户说"帮我写复现代码提示词"、"如何用PyTorch实现？"
 * 模式: Thinking
 *
 * 靶向调用区块：Methodology + Settings_Data
 * 从方法论中抓取网络架构和算法步骤，从实验设置中抓取超参数
 */
export async function executeCodePromptEngineer(paperId: string, userId: string, query: string) {
    const chunks = await getPaperChunksBySections(paperId, ['Methodology', 'Settings_Data'], 40000);

    const contextText = chunks?.map(c => `[${c.section_type}]\n${c.content}`).join('\n\n') || '暂无相关内容。';

    const prompt = getPrompt('code_prompt_engineer', {
        query,
        context: contextText.slice(0, 40000)
    });

    const stream = await callThinkingModel([{ role: 'user', content: prompt }], { stream: true });
    return stream;
}
