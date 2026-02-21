import { NextRequest, NextResponse } from 'next/server';
import { callFastModel } from '../../../lib/llm';
import { createSupabaseAdmin } from '../../../lib/supabase';
import { rateLimit } from '../../../lib/redis-cache';
// 核心速读与理解类技能
import { executeContributionExtractor } from './skills/contribution_extractor';
import { executeConceptExplainer } from './skills/concept_explainer';
import { executeFigureAnalyst } from './skills/figure_analyst';
import { executeContextualMathDecoder } from './skills/contextual_math_decoder';
import { executeResultsSnapshot } from './skills/results_snapshot';
// 批判与审查类技能
import { executeMethodologyCritic } from './skills/methodology_critic';
import { executeDataConsistency } from './skills/data_consistency';
// 辅助生产类技能
import { executeCodePromptEngineer } from './skills/code_prompt_engineer';
import { executeCitationHelper } from './skills/citation_helper';
import { executeNoteSynthesizer } from './skills/note_synthesizer';
// 兜底技能
import { executeGeneralFallback } from './skills/general_fallback';

export async function POST(req: NextRequest) {
    try {
        const userId = req.headers.get('x-user-id') || 'anonymous';

        const isAllowed = await rateLimit(userId, 30, 60);
        if (!isAllowed) {
            return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
        }

        const body = await req.json();
        const { paperId, forceThinking, sessionId } = body;
        // 兼容前端 question 和 query 两种字段名
        const query = body.query || body.question;

        if (!paperId || !query) {
            return NextResponse.json({ error: 'Missing paperId or query' }, { status: 400 });
        }

        // 检查状态
        const { data: paper } = await createSupabaseAdmin().from('papers').select('parse_status').eq('id', paperId).single();
        if (paper?.parse_status !== 'parsed' && paper?.parse_status !== 'low_quality') {
            return NextResponse.json({ error: 'Paper not parsed yet' }, { status: 400 });
        }

        // 意图识别 (Router)
        const routerPrompt = `
分析用户的论文提问意图，将其归类为以下之一，并输出严格的 JSON 格式。

技能列表（11个核心技能）：

**第一类：核心速读与理解 (Understanding)**
- contribution_extractor: 询问论文讲了什么、核心贡献、总结、摘要。特征词：讲了什么、贡献、总结、摘要、主要观点、核心问题、TL;DR
- results_snapshot: 询问实验效果、SOTA表现、性能指标。特征词：效果、结果、SOTA、表现、实验、对比、提升、性能、指标
- figure_analyst: 询问图表、架构图、流程图解读。特征词：图、表、Figure、Table、架构图、流程图、解释一下图X
- contextual_math_decoder: 询问公式推导、变量含义、数学原理。特征词：公式、推导、方程、变量、损失函数、Loss、Equation、$、_、^
- concept_explainer: 询问名词解释、概念定义。特征词：是什么、什么是、解释、定义、机制、是指什么、名词解释

**第二类：批判与审查 (Critique)**
- methodology_critic: 询问论文漏洞、局限性、逻辑严谨性。特征词：漏洞、局限性、缺点、不足、缺陷、批判、客观评价、Limitation、Assumption
- data_consistency: 询问数据一致性、图表矛盾。特征词：一致性、作假、对不上、相符、冲突、矛盾、对比图表

**第三类：辅助生产 (Production)**
- code_prompt_engineer: 请求代码复现提示词、实现Prompt。特征词：代码、复现、提示词、实现、PyTorch、TensorFlow、Prompt、伪代码
- citation_helper: 询问如何引用、文献综述。特征词：引用、BibTeX、文献综述、Reference、Cite、格式
- note_synthesizer: 请求整理笔记、提炼金句。特征词：笔记、整理、提炼、金句、心得、大纲、Mindmap

**兜底技能**
- general_qa_fallback: 其他所有复杂、开放域、无法归类的深度问题

技能类型分类：
- fast: results_snapshot, concept_explainer, citation_helper, note_synthesizer
- thinking: contribution_extractor, figure_analyst, contextual_math_decoder, methodology_critic, data_consistency, code_prompt_engineer, general_qa_fallback

必须输出如下格式（纯 JSON）：
{
  "intent": "技能name",
  "skill_type": "fast 或 thinking",
  "entity": "实体名如 Figure 3，或 null",
  "confidence": 0.0-1.0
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

        // 验证意图白名单
        const validIntents = [
            'contribution_extractor', 'results_snapshot', 'figure_analyst',
            'contextual_math_decoder', 'concept_explainer', 'methodology_critic',
            'data_consistency', 'code_prompt_engineer', 'citation_helper',
            'note_synthesizer', 'general_qa_fallback'
        ];

        let intent = routerResult.intent;
        let skillType = routerResult.skill_type || 'fast';

        // 兜底策略：置信度低或不在白名单中，强制使用兜底技能
        if (routerResult.confidence < 0.5 || !validIntents.includes(intent)) {
            intent = 'general_qa_fallback';
            skillType = 'thinking';
        }

        // 检查是否需要强制切换到深度思考模式（通过请求头）
        const forceThinkingHeader = req.headers.get('x-force-thinking') === 'true';
        if (forceThinking === true || forceThinkingHeader) {
            skillType = 'thinking';
            console.log('[Router] Force switched to thinking mode');
        }

        console.log('[Router] Intent routed to:', intent, '| Skill type:', skillType);

        let stream;
        switch (intent) {
            // === 第一类：核心速读与理解 ===
            case 'contribution_extractor':
                stream = await executeContributionExtractor(paperId, userId, query, skillType);
                break;
            case 'results_snapshot':
                stream = await executeResultsSnapshot(paperId, userId, query, skillType);
                break;
            case 'figure_analyst':
                stream = await executeFigureAnalyst(paperId, userId, query, routerResult.entity);
                break;
            case 'contextual_math_decoder':
                stream = await executeContextualMathDecoder(paperId, userId, query);
                break;
            case 'concept_explainer':
                stream = await executeConceptExplainer(paperId, userId, query, routerResult.entity, skillType);
                break;
            // === 第二类：批判与审查 ===
            case 'methodology_critic':
                stream = await executeMethodologyCritic(paperId, userId, query);
                break;
            case 'data_consistency':
                stream = await executeDataConsistency(paperId, userId, query);
                break;
            // === 第三类：辅助生产 ===
            case 'code_prompt_engineer':
                stream = await executeCodePromptEngineer(paperId, userId, query);
                break;
            case 'citation_helper':
                stream = await executeCitationHelper(paperId, userId, query, skillType);
                break;
            case 'note_synthesizer':
                stream = await executeNoteSynthesizer(paperId, userId, query, skillType);
                break;
            // === 兜底技能 ===
            default:
                stream = await executeGeneralFallback(paperId, userId, query);
                break;
        }

        // 在 SSE 流头部注入元数据事件（intent、skillType 等），供前端渲染技能标签
        const metadataEvent = `data: ${JSON.stringify({ __metadata: true, intent, skillType, confidence: routerResult.confidence })}

`;
        const metaEncoder = new TextEncoder();

        // 将 OpenAI SDK AsyncIterable 流转换为标准 ReadableStream (SSE 格式)
        let fullResponse = '';
        const readableStream = new ReadableStream({
            async start(controller) {
                // 1. 先发送元数据事件
                controller.enqueue(metaEncoder.encode(metadataEvent));

                try {
                    // 2. 逐块处理 OpenAI 流
                    for await (const chunk of stream) {
                        const delta = chunk.choices?.[0]?.delta;
                        if (!delta) continue;

                        // DashScope thinking 模式：reasoning_content 是思考过程，content 是最终回答
                        // 将思考内容用 [THINK] 标记输出，便于前端可选展示
                        if ((delta as any).reasoning_content) {
                            const thinkChunk = { thinking: (delta as any).reasoning_content };
                            controller.enqueue(metaEncoder.encode(`data: ${JSON.stringify(thinkChunk)}\n\n`));
                        }

                        if (delta.content) {
                            fullResponse += delta.content;
                            // 按 OpenAI 标准格式发送内容
                            const sseChunk = { choices: [{ delta: { content: delta.content } }] };
                            controller.enqueue(metaEncoder.encode(`data: ${JSON.stringify(sseChunk)}\n\n`));
                        }
                    }

                    // 3. 发送结束标记
                    controller.enqueue(metaEncoder.encode('data: [DONE]\n\n'));

                    // 4. 保存会话消息
                    if (sessionId && fullResponse) {
                        try {
                            const messagesToInsert = [
                                { session_id: sessionId, role: 'user', content: query },
                                { session_id: sessionId, role: 'assistant', content: fullResponse }
                            ];
                            await createSupabaseAdmin().from('ai_chat_messages').insert(messagesToInsert);
                            await createSupabaseAdmin().from('ai_chat_sessions').update({
                                preview: query.substring(0, 100),
                            }).eq('id', sessionId);
                        } catch (e) {
                            console.error('Failed to save chat message:', e);
                        }
                    }
                } catch (err) {
                    console.error('[AI Stream] Error during streaming:', err);
                } finally {
                    controller.close();
                }
            }
        });

        return new Response(readableStream, {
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
