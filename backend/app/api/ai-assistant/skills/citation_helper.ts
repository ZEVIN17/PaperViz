import { getPaperChunks } from '../../../../lib/paper-db';
import { callFastModel } from '../../../../lib/llm';

/**
 * 技能 9: 引用与综述助手 (Citation Helper)
 * 触发场景：用户问"怎么引用这篇论文？"、"给我一段文献综述的介绍文字"
 * 模式: Fast
 */
export async function executeCitationHelper(paperId: string, userId: string, query: string) {
    // 获取论文基本信息
    const chunks = await getPaperChunks(paperId, [
        'Title', 'Abstract', 'Introduction', 'Authors', 'Publication'
    ]);
    
    const contextText = chunks?.map(c => `[${c.section_type}]\n${c.content}`).join('\n\n') || '';

    const prompt = `
# 任务
用户需要引用这篇论文或撰写相关的文献综述介绍。请生成标准的引用格式和综述段落。

# 输出要求

## 1. BibTeX 引用格式
生成规范的BibTeX条目，包含：
- 作者姓名
- 论文标题
- 发表会议/期刊（如CVPR、NeurIPS、ICML、ICLR、Nature、Science等）
- 发表年份
- 页码和DOI（如有）

## 2. 其他引用格式
同时提供：
- GB/T 7714 格式（中文常用）
- APA 格式
- MLA 格式

## 3. 综述介绍段落
撰写一段150-200字的文献综述介绍文字，要求：
- 概括论文的核心贡献
- 说明该工作与现有研究的关系（填补了哪些空白）
- 使用学术综述的语体风格
- 可作为文献综述中的一段直接引用

# 用户请求
${query}

# 参考文本
${contextText.slice(0, 20000)}
`;

    const stream = await callFastModel([{ role: 'user', content: prompt }], { stream: true });
    return stream;
}
