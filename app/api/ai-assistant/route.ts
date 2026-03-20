import { NextRequest, NextResponse } from 'next/server';
import { callFastModel, callThinkingModel } from '../../../lib/llm';
import { createSupabaseAdmin } from '../../../lib/supabase';
import { rateLimit, getCache, setCache } from '../../../lib/redis-cache';
import { getPromptTemplate } from '../../../lib/prompt-manager';
import { getUserQuotaInfo, updateUserUsage, calculateChatCost } from '@/lib/quota';
import { estimateTokens, estimateTokensFromTexts } from '@/lib/tokenizer';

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

        // 获取客户端 IP 用于限流
        const forwarded = req.headers.get('x-forwarded-for');
        const clientIp = forwarded ? forwarded.split(',')[0].trim() : (req.ip || 'unknown');

        // 高风险修复：添加严格限流保护
        // 1. 用户级别限流：每分钟最多 2 次 AI 论文解析请求
        const isAllowed = await rateLimit(`ai_chat_user:${userId}`, 2, 60);
        if (!isAllowed) {
            console.warn(`[ai-assistant] 用户 ${userId.substring(0, 8)} 请求过于频繁，已被限流`);
            return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
        }

        // 2. IP 级别限流：每分钟最多 5 次请求
        if (clientIp && clientIp !== 'unknown') {
            const isIpAllowed = await rateLimit(`ai_chat_ip:${clientIp}`, 5, 60);
            if (!isIpAllowed) {
                console.warn(`[ai-assistant] IP ${clientIp} 请求过于频繁，已被限流`);
                return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
            }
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

        // 高风险修复：过滤空白或乱码文本，防止无效 Token 消耗
        const trimmedQuery = query.trim();
        if (trimmedQuery.length < 2) {
            return NextResponse.json({ error: 'Query too short' }, { status: 400 });
        }

        // 检测乱码特征（非打印字符占比过高）
        const printableChars = trimmedQuery.replace(/[^\x20-\x7E\u4e00-\u9fa5]/g, '').length;
        const nonPrintableRatio = 1 - (printableChars / trimmedQuery.length);
        if (nonPrintableRatio > 0.5) {
            console.warn(`[ai-assistant] 检测到乱码输入，已拦截`);
            return NextResponse.json({ error: 'Invalid query content' }, { status: 400 });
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

        // 额度校验：AI对话Token
        const quotaInfo = await getUserQuotaInfo(userId);
        const { config, remaining, isOverCostCeil } = quotaInfo;

        if (isOverCostCeil) {
            return NextResponse.json({
                success: false,
                code: 'OVER_COST_CEILING',
                message: '您的月度成本已达上限，高成本功能已暂停使用'
            }, { status: 402 });
        }

        // 获取历史消息（用于多轮对话）
        const history = body.history || [];

        // 格式化历史对话
        const formattedHistory = history.map((h: any) => ({
            role: h.role,
            content: h.content
        }));

        // 预估Token数量（基于内容长度估算）
        const historyLength = formattedHistory.reduce((acc: number, m: { content: string }) => acc + m.content.length, 0);
        const estimatedTokens = Math.ceil((systemPrompt.length + query.length + paperContent.length + historyLength) / 4);
        if (config.chat_max_tokens_monthly !== -1 && remaining.chatTokens !== -1 && estimatedTokens > remaining.chatTokens) {
            return NextResponse.json({
                success: false,
                code: 'OVER_QUOTA_CHAT',
                message: `Token额度不足，还剩约 ${remaining.chatTokens} Tokens`,
                data: {
                    currentTier: config.tier_code,
                    usedQuota: Number(quotaInfo.usage.chat_tokens_used) + estimatedTokens,
                    totalQuota: config.chat_max_tokens_monthly,
                    upgradeUrl: '/pricing'
                }
            }, { status: 402 });
        }

        // 校验是否可以使用 Plus/Thinking 模型
        const isThinkingMode = chatMode === 'thinking';
        if (isThinkingMode && !config.chat_allow_plus_model) {
            return NextResponse.json({
                success: false,
                code: 'MODEL_NOT_ALLOWED',
                message: '您当前的套餐不支持深度思考模式（Plus），可升级订阅方案获取更多功能'
            }, { status: 402 });
        }

        // 构建当前用户消息（包含问题 + 上下文）
        const userMessageContent = `用户问题：${query}

参考论文内容：
${metadata ? `【论文信息】\n标题: ${metadata.title || '未知'}\n作者: ${metadata.authors || '未知'}\n年份: ${metadata.year || '未知'}\n\n` : ''}${statusCheck.fallback ? '[注意] 该论文采用了传统 PDF 解析方式，部分内容可能不完整。\n\n' : ''}${paperContent}`;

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
        // 在 try 外部声明 token 追踪变量，用于 finally 块兜底计费
        let inputTokens = 0;
        let outputTokens = 0;
        let actualModel = isThinkingMode ? 'qwen3.5-plus' : 'qwen-flash';
        let hasBilled = false; // 标记是否已经计费
        let thinkingContent = ''; // 存储思考过程内容

        const readableStream = new ReadableStream({
            async start(controller) {
                // 1. 先发送元数据事件
                controller.enqueue(metaEncoder.encode(metadataEvent));

                // 用于记录最后一个chunk的usage（云端API返回的真实数据）
                let lastUsage: any = null;

                try {
                    // 2. 逐块处理 OpenAI 流
                    for await (const chunk of stream) {
                        // 优先记录usage数据（开启 stream_options 后，最后一个chunk会携带精确用量）
                        if (chunk.usage) {
                            lastUsage = chunk.usage;
                            console.log(`[AI Assistant] 云端返回精确usage: prompt_tokens=${chunk.usage.prompt_tokens}, completion_tokens=${chunk.usage.completion_tokens}, total_tokens=${chunk.usage.total_tokens}`);
                        }

                        const delta = chunk.choices?.[0]?.delta;
                        if (!delta) continue;

                        // 思考模式：reasoning_content 是思考过程，content 是最终回答
                        if ((delta as any).reasoning_content) {
                            const thinkChunk = { thinking: (delta as any).reasoning_content };
                            controller.enqueue(metaEncoder.encode(`data: ${JSON.stringify(thinkChunk)}\n\n`));
                            // 累加思考内容长度
                            thinkingContent += (delta as any).reasoning_content;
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

                    // 4. 使用云端API返回的真实usage数据更新用量
                    try {
                        const quotaInfo = await getUserQuotaInfo(userId);

                        // 优先使用云端API返回的真实usage数据
                        let totalTokens = 0;

                        if (lastUsage) {
                            // 使用云端API返回的真实数据
                            totalTokens = lastUsage.total_tokens || 0;
                            inputTokens = lastUsage.prompt_tokens || 0;
                            outputTokens = lastUsage.completion_tokens || 0;
                            console.log(`[AI Assistant] 云端返回usage: total=${totalTokens}, input=${inputTokens}, output=${outputTokens}`);
                        } else {
                            // 如果没有返回usage，回退到本地估算（使用 tiktoken，误差 ≤0.1%）
                            console.warn('[AI Assistant] 未获取到云端usage数据，使用 tiktoken 估算');

                            // 使用 tiktoken 进行精确估算
                            // 输入 tokens：systemPrompt + query + history 内容
                            const historyContents = formattedHistory.map((m: { content: string }) => m.content);
                            inputTokens = estimateTokensFromTexts([systemPrompt, query, ...historyContents]);

                            // 输出 tokens：最终回答 + 思考过程（深度思考模式）
                            outputTokens = estimateTokens(fullResponse + thinkingContent);

                            totalTokens = inputTokens + outputTokens;

                            console.log(`[AI Assistant] tiktoken 估算: input=${inputTokens}, output=${outputTokens}, total=${totalTokens}, thinkingLength=${thinkingContent.length}`);
                        }

                        const chatCost = calculateChatCost(inputTokens, outputTokens, actualModel);
                        const newChatTokensUsed = Number(quotaInfo.usage.chat_tokens_used) + totalTokens;
                        const newCostTotal = Number(quotaInfo.usage.cost_total_monthly) + chatCost;

                        await updateUserUsage(userId, {
                            chat_tokens_used: newChatTokensUsed,
                            cost_total_monthly: newCostTotal
                        });

                        // 标记已计费，避免 finally 块重复计费
                        hasBilled = true;

                        console.log(`[AI Assistant] 用户 ${userId.substring(0, 8)} 消耗 ${outputTokens} 输出 tokens，成本 ${chatCost.toFixed(4)} 元`);

                        // 发送用量信息给前端
                        const usageData = {
                            __usage: {
                                totalTokens: totalTokens,
                                inputTokens,
                                outputTokens,
                                thinkingTokens: isThinkingMode ? Math.ceil(thinkingContent.length / 3) : 0,
                                chatTokensUsed: newChatTokensUsed,
                                costTotal: newCostTotal,
                                model: actualModel
                            }
                        };
                        controller.enqueue(metaEncoder.encode(`data: ${JSON.stringify(usageData)}\n\n`));

                        console.log(`[AI Assistant] 用户 ${userId.substring(0, 8)} 本次消耗: input=${inputTokens}, output=${outputTokens}, total=${totalTokens}, 成本=${chatCost.toFixed(4)} 元`);
                    } catch (usageErr) {
                        console.error('[AI Assistant] 更新用量失败:', usageErr);
                    }

                    // 5. 保存会话消息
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
                    // 兜底计费逻辑：即使前端断开连接，也要在后台扣除费用
                    // 只有在产生了输出且尚未计费的情况下才执行
                    if (!hasBilled && outputTokens > 0) {
                        try {
                            const quotaInfo = await getUserQuotaInfo(userId);
                            const totalTokens = inputTokens + outputTokens;
                            const chatCost = calculateChatCost(inputTokens, outputTokens, actualModel);

                            await updateUserUsage(userId, {
                                chat_tokens_used: Number(quotaInfo.usage.chat_tokens_used) + totalTokens,
                                cost_total_monthly: Number(quotaInfo.usage.cost_total_monthly) + chatCost
                            });

                            console.log(`[AI Assistant] 兜底计费：用户 ${userId.substring(0, 8)} 消耗 ${outputTokens} 输出 tokens，成本 ${chatCost.toFixed(4)} 元（前端可能已断开）`);
                        } catch (fallbackErr) {
                            console.error('[AI Assistant] 兜底计费失败:', fallbackErr);
                        }
                    }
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
        console.error('Error stack:', e.stack);
        console.error('Error cause:', e.cause);
        
        // 提供更详细的错误信息用于调试
        const errorMessage = e.message || 'Internal error';
        const isTimeout = errorMessage.includes('timeout') || errorMessage.includes('Timeout');
        const isNetwork = errorMessage.includes('network') || errorMessage.includes('fetch');
        
        return NextResponse.json({ 
            error: errorMessage,
            debug: {
                type: e.name || 'Error',
                isTimeout,
                isNetwork,
            }
        }, { status: isTimeout ? 504 : 500 });
    }
}
