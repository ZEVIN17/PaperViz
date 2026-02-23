import { NextRequest, NextResponse } from 'next/server';
import { callFastModel, callThinkingModel } from '../../../lib/llm';
import { createSupabaseAdmin } from '../../../lib/supabase';
import { rateLimit, getCache, setCache } from '../../../lib/redis-cache';
import { getPromptTemplate } from '../../../lib/prompt-manager';

/**
 * 获取论文的完整内容（简化版，不做语义分块）
 * 优先从 paper_chunks 获取，如果没有则回退到 papers.full_text
 */
async function getFullPaperContent(paperId: string): Promise<string> {
    const cacheKey = `full_content:${paperId}`;
    let content = await getCache<string>(cacheKey);

    if (!content) {
        // 首先尝试从 paper_chunks 获取
        const { data: chunks, error: chunksError } = await createSupabaseAdmin()
            .from('paper_chunks')
            .select('content, section_type, page_nums')
            .eq('paper_id', paperId)
            .order('chunk_index', { ascending: true });

        if (chunksError) {
            console.error('Error fetching paper chunks:', chunksError);
        }

        // 如果有 chunks 数据
        if (chunks && chunks.length > 0) {
            content = chunks.map(chunk => {
                const sectionLabel = chunk.section_type || 'General';
                const pageInfo = chunk.page_nums ? ` (Page ${chunk.page_nums[0]})` : '';
                return `[${sectionLabel}]${pageInfo}\n${chunk.content}`;
            }).join('\n\n');
        } else {
            // 回退到 papers.full_text
            console.log('[AI Chat] No chunks found, falling back to papers.full_text');
            const { data: paper, error: paperError } = await createSupabaseAdmin()
                .from('papers')
                .select('full_text, title')
                .eq('id', paperId)
                .single();

            if (paperError) {
                console.error('Error fetching paper full_text:', paperError);
                throw paperError;
            }

            content = paper?.full_text || '';
            
            // 如果有标题，添加为开头
            if (paper?.title) {
                content = `[论文标题: ${paper.title}]\n\n${content}`;
            }
        }

        // 如果仍然没有内容
        if (!content) {
            console.warn('[AI Chat] No content found for paper:', paperId);
            content = '';
        }

        // 缓存 15 分钟
        await setCache(cacheKey, content, 900);
    }

    return content;
}

/**
 * 获取论文元数据
 */
async function getPaperMetadata(paperId: string) {
    const { data, error } = await createSupabaseAdmin()
        .from('papers')
        .select('id, title, authors, year, parse_status')
        .eq('id', paperId)
        .single();

    if (error) throw error;
    return data;
}

/**
 * 检查论文解析状态
 * 支持以下状态：
 * - parsed: 已完成OCR解析，有chunks数据
 * - low_quality: OCR失败，使用传统PDF解析
 * - legacy: 旧论文，只有full_text字段
 */
async function checkPaperStatus(paperId: string): Promise<{ allowed: boolean; status: string; fallback: boolean }> {
    const { data: paper } = await createSupabaseAdmin()
        .from('papers')
        .select('parse_status, full_text')
        .eq('id', paperId)
        .single();

    const status = paper?.parse_status || 'unparsed';

    // 如果有 full_text，也允许对话（可能是旧数据）
    if (paper?.full_text) {
        // 如果状态是 parsed 或 low_quality，说明有高质量解析
        // 否则说明是旧数据，使用 legacy 模式
        const effectiveStatus = (status === 'parsed' || status === 'low_quality') ? status : 'legacy';
        return { allowed: true, status: effectiveStatus, fallback: effectiveStatus !== 'parsed' };
    }

    // parsed 和 low_quality 都允许对话
    if (status === 'parsed' || status === 'low_quality') {
        return { allowed: true, status, fallback: status === 'low_quality' };
    }

    return { allowed: false, status, fallback: false };
}

export async function POST(req: NextRequest) {
    try {
        const userId = req.headers.get('x-user-id') || 'anonymous';

        // 速率限制
        const isAllowed = await rateLimit(userId, 30, 60);
        if (!isAllowed) {
            return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
        }

        const body = await req.json();
        const { paperId, forceThinking, sessionId } = body;
        // 兼容前端 question 和 query 两种字段名
        const query = body.query || body.question;
        // 支持 chatMode: 'fast' | 'thinking'
        const chatMode = body.chatMode || (forceThinking ? 'thinking' : 'fast');

        if (!paperId || !query) {
            return NextResponse.json({ error: 'Missing paperId or query' }, { status: 400 });
        }

        // 检查论文解析状态
        const statusCheck = await checkPaperStatus(paperId);
        if (!statusCheck.allowed) {
            return NextResponse.json({ 
                error: 'Paper not parsed yet', 
                parseStatus: statusCheck.status 
            }, { status: 400 });
        }

        // 获取论文内容
        let paperContent = '';
        let metadata = null;
        
        try {
            paperContent = await getFullPaperContent(paperId);
            metadata = await getPaperMetadata(paperId);
        } catch (err) {
            console.error('Error fetching paper content:', err);
            // 如果获取失败，尝试使用 fallback 方式
            // 这在 low_quality 状态下也可能发生
            paperContent = '[论文内容获取失败，请告知用户]';
        }

        // 获取系统提示词（基础角色定义）
        let systemPrompt = '';
        try {
            systemPrompt = getPromptTemplate('system_prompt');
        } catch (e) {
            console.warn('Failed to load system_prompt:', e);
        }

        // 获取历史消息（用于多轮对话）
        const history = body.history || [];

        // 格式化历史对话
        const formattedHistory = history.map((h: any) => ({
            role: h.role,
            content: h.content
        }));

        // 构建当前用户消息（包含问题 + 上下文）
        const userMessageContent = `用户问题：${query}

参考论文内容：
${metadata ? `【论文信息】\n标题: ${metadata.title || '未知'}\n作者: ${metadata.authors || '未知'}\n年份: ${metadata.year || '未知'}\n\n` : ''}${statusCheck.fallback ? '[注意] 该论文采用了传统 PDF 解析方式，部分内容可能不完整。\n\n' : ''}${paperContent}`;

        // 根据用户选择的模式选择模型
        const isThinkingMode = chatMode === 'thinking';

        console.log(`[AI Chat] Mode: ${isThinkingMode ? 'thinking (qwen3.5-plus)' : 'fast (qwen-flash)'}, Paper: ${paperId}`);

        // 调用模型
        const stream = isThinkingMode 
            ? await callThinkingModel(
                [{ role: 'user', content: userMessageContent }],
                { stream: true },
                systemPrompt,
                formattedHistory
            )
            : await callFastModel(
                [{ role: 'user', content: userMessageContent }],
                { stream: true },
                systemPrompt,
                formattedHistory
            );

        // 准备 SSE 流
        const metaEncoder = new TextEncoder();
        
        // 发送元数据事件（模式信息）
        const metadataEvent = `data: ${JSON.stringify({ 
            __metadata: true, 
            mode: isThinkingMode ? 'thinking' : 'fast',
            parseStatus: statusCheck.status,
            fallback: statusCheck.fallback
        })}\n\n`;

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

                        // 思考模式：reasoning_content 是思考过程，content 是最终回答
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
