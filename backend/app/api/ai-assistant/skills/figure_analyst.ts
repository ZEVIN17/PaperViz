import { getPaperFigures } from '../../../../lib/paper-db';
import { callThinkingModel } from '../../../../lib/llm';

export async function executeFigureAnalyst(paperId: string, userId: string, query: string, entity: string) {
    // 根据意图识别抓取图片
    let searchString = entity ? entity.replace(/[^\w\s]/gi, '').trim() : '';
    const figures = await getPaperFigures(paperId, searchString);
    const targetFigure = figures?.[0];

    let contentParams: any[] = [];

    if (targetFigure && targetFigure.image_url) {
        contentParams = [
            {
                type: 'text', text: `
# 任务
用户希望解析图表。请结合提供的图表图片及图注，深度分析用户的疑问。
# 图注信息
${targetFigure.caption}
# 用户问题
${query}
` },
            { type: 'image_url', image_url: { url: targetFigure.image_url } }
        ];
    } else {
        contentParams = [
            {
                type: 'text', text: `
# 任务
用户询问了一个关于图表的疑问，但数据库中未能精准查出对应图表的资源图片。
# 用户问题
${query}

请尝试基于客观常识或逻辑给出推测性答复，并提示用户你没有直接看到该图表。
` }
        ];
    }

    const stream = await callThinkingModel([{ role: 'user', content: contentParams }], { stream: true });
    return stream;
}
