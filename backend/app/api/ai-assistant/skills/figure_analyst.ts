import { getPaperFigures } from '../../../../lib/paper-db';
import { callThinkingModel } from '../../../../lib/llm';
import { getPrompt } from '../../../../lib/prompt-manager';

export async function executeFigureAnalyst(paperId: string, userId: string, query: string, entity: string) {
    // 根据意图识别抓取图片
    let searchString = entity ? entity.replace(/[^\w\s]/gi, '').trim() : '';
    const figures = await getPaperFigures(paperId, searchString);
    const targetFigure = figures?.[0];

    let contentParams: any[] = [];

    if (targetFigure && targetFigure.image_url) {
        const prompt = getPrompt('figure_analyst', {
            caption: targetFigure.caption,
            query
        });
        contentParams = [
            { type: 'text', text: prompt },
            { type: 'image_url', image_url: { url: targetFigure.image_url } }
        ];
    } else {
        const prompt = getPrompt('figure_analyst_no_image', {
            query
        });
        contentParams = [
            { type: 'text', text: prompt }
        ];
    }

    const stream = await callThinkingModel([{ role: 'user', content: contentParams }], { stream: true });
    return stream;
}
