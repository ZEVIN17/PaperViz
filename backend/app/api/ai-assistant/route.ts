import { NextRequest, NextResponse } from 'next/server';
import { callFastModel } from '../../../lib/llm';
import { supabaseAdmin } from '../../../lib/paper-db';
import { executeContributionExtractor } from './skills/contribution_extractor';
import { executeConceptExplainer } from './skills/concept_explainer';
import { executeFigureAnalyst } from './skills/figure_analyst';
import { executeGeneralFallback } from './skills/general_fallback';

export async function POST(req: NextRequest) {
    try {
        const userId = req.headers.get('x-user-id') || 'anonymous';

        const body = await req.json();
        const { paperId, query } = body;

        if (!paperId || !query) {
            return NextResponse.json({ error: 'Missing paperId or query' }, { status: 400 });
        }

        // 检查状态
        const { data: paper } = await supabaseAdmin.from('papers').select('parse_status').eq('id', paperId).single();
        if (paper?.parse_status !== 'parsed' && paper?.parse_status !== 'low_quality') {
            return NextResponse.json({ error: 'Paper not parsed yet' }, { status: 400 });
        }

        // 意图识别 (Router)
        const routerPrompt = `
分析用户的论文提问意图，将其归类为以下之一，并输出严格的 JSON 格式。
技能列表：
- contribution_extractor: 询问论文讲了什么、核心贡献、总结、摘要。
- concept_explainer: 询问名词解释、概念定义。
- figure_analyst: 询问图表、架构图，包含具体的 Figure X, Table Y。
- general_qa_fallback: 其他所有复杂推导、批判、开放域问题。

必须输出如下格式（纯 JSON）：
{
  "intent": "技能name",
  "skill_type": "fast",
  "entity": "实体名如 Figure 3，或 null",
  "confidence": 0.98
}
        `;

        const routerResponseTxt = await callFastModel([
            { role: 'system', content: routerPrompt },
            { role: 'user', content: query }
        ], { jsonOutput: true });

        // 容错解析
        let routerResult: any = { intent: "general_qa_fallback", confidence: 0 };
        try {
            if (typeof routerResponseTxt === 'string') {
                routerResult = JSON.parse(routerResponseTxt.trim());
            }
        } catch (e) {
            console.error('JSON parse fail for router: ', e);
        }

        let intent = routerResult.intent;
        if (routerResult.confidence < 0.5 || !['contribution_extractor', 'concept_explainer', 'figure_analyst'].includes(intent)) {
            intent = 'general_qa_fallback';
        }

        console.log('[Router] Intent routed to:', intent);

        let stream;
        switch (intent) {
            case 'contribution_extractor':
                stream = await executeContributionExtractor(paperId, userId, query);
                break;
            case 'concept_explainer':
                stream = await executeConceptExplainer(paperId, userId, query, routerResult.entity);
                break;
            case 'figure_analyst':
                stream = await executeFigureAnalyst(paperId, userId, query, routerResult.entity);
                break;
            default:
                stream = await executeGeneralFallback(paperId, userId, query);
                break;
        }

        return new Response(stream.toReadableStream(), {
            headers: {
                'Content-Type': 'text/event-stream',
                'Cache-Control': 'no-cache',
                'Connection': 'keep-alive',
            }
        });
    } catch (e: any) {
        console.error('AI Assistant Error:', e);
        return NextResponse.json({ error: e.message || 'Internal error' }, { status: 500 });
    }
}
