/**
 * AI 聊天 API（流式响应）
 * POST /api/chat
 * 
 * 功能：
 * 1. 从 Supabase 获取论文的 full_text
 * 2. 调用 Qwen-Plus API
 * 3. 使用流式响应返回结果
 *
 * AI 密钥通过 lib/env.ts 统一读取（LLM_API_KEY → 对话功能专用）
 */

import { NextRequest } from 'next/server';
import OpenAI from 'openai';
import { createSupabaseAdmin } from '@/lib/supabase';
import { env } from '@/lib/env';
import { getUserId } from '@/lib/auth';
import { getUserQuotaInfo, updateUserUsage, truncateChatHistory, checkPlusModelAccess, calculateChatCost } from '@/lib/quota';

// DashScope/LLM API 配置（兼容 OpenAI SDK）
// 使用 env.ts 统一读取，支持 LLM_API_KEY 和 DASHSCOPE_API_KEY 回退
const dashscopeClient = new OpenAI({
    apiKey: env.llmApiKey(),
    baseURL: env.llmBaseUrl(),
});

// 请求体类型定义
interface ChatRequest {
    question: string;
    paperId: string;
    history?: Array<{ role: 'user' | 'assistant'; content: string }>;
}

// 系统提示模板
const SYSTEM_PROMPT_TEMPLATE = `你是一名专业的研究助理，专门帮助用户理解和分析学术论文。

请根据以下论文内容来回答用户的问题：
- 始终基于提供的论文内容进行回答
- 如果问题超出论文范围，请明确指出
- 使用清晰、学术性的语言
- 在适当时引用论文中的具体内容

论文内容：
{full_text}`;

export async function POST(request: NextRequest) {
    try {
        // 解析请求体
        const body: ChatRequest = await request.json();

        // 从 JWT 获取真实用户 ID
        const [userId, authError] = getUserId(request);
        if (authError) {
            return new Response(
                JSON.stringify({ error: '未授权访问' }),
                { status: 401, headers: { 'Content-Type': 'application/json' } }
            );
        }

        // 参数验证
        if (!body.question || !body.paperId) {
            return new Response(
                JSON.stringify({ error: '缺少必要参数: question, paperId' }),
                { status: 400, headers: { 'Content-Type': 'application/json' } }
            );
        }

        // 从数据库获取论文内容（加入 user_id 归属校验，防止越权读取他人论文全文）
        const supabase = createSupabaseAdmin();
        const { data: paper, error: dbError } = await supabase
            .from('papers')
            .select('full_text, status')
            .eq('id', body.paperId)
            .eq('user_id', userId)
            .single();

        if (dbError || !paper) {
            return new Response(
                JSON.stringify({ error: '论文不存在或无权访问' }),
                { status: 404, headers: { 'Content-Type': 'application/json' } }
            );
        }

        let fullText = paper.full_text;

        // 如果 full_text 为空但状态已就绪（如 Demo 论文），尝试从 metadata 构建
        if (!fullText && paper.status === 'ready') {
            const { data: sections } = await supabase
                .from('paper_metadata')
                .select('content')
                .eq('paper_id', body.paperId)
                .order('sort_order', { ascending: true });

            if (sections && sections.length > 0) {
                fullText = sections.map(s => s.content).join('\n\n');
            }
        }

        const promptText = fullText ? fullText : '（受限于解析失败或仍在处理中，当前暂无该论文完整的抽取文本。如果用户明确提问某篇内容，请明确告知用户该论文尚未就绪，但您可以尽力提供学术经验方向的一般性解答。）';

        // 额度校验
        const quotaInfo = await getUserQuotaInfo(userId);
        const { config, remaining, isOverCostCeil } = quotaInfo;

        if (isOverCostCeil) {
            return new Response(
                JSON.stringify({
                    success: false,
                    code: 'OVER_COST_CEILING',
                    message: '您的月度成本已达上限，高成本功能已暂停使用'
                }),
                { status: 402, headers: { 'Content-Type': 'application/json' } }
            );
        }

        // 额度校验：Token 数量（预估）
        const estimatedTokens = Math.ceil((promptText.length + body.question.length) / 4);
        if (config.chat_max_tokens_monthly !== -1 && remaining.chatTokens !== -1 && estimatedTokens > remaining.chatTokens) {
            return new Response(
                JSON.stringify({
                    success: false,
                    code: 'OVER_QUOTA_CHAT',
                    message: `Token额度不足，还剩约 ${remaining.chatTokens} Tokens`,
                    data: {
                        currentTier: config.tier_code,
                        usedQuota: Number(quotaInfo.usage.chat_tokens_used) + estimatedTokens,
                        totalQuota: config.chat_max_tokens_monthly,
                        upgradeUrl: '/pricing'
                    }
                }),
                { status: 402, headers: { 'Content-Type': 'application/json' } }
            );
        }

        // 校验是否可以使用 Plus 模型，并获取实际使用的模型
        let actualModel = env.llmModel();
        const modelCheck = checkPlusModelAccess(config, actualModel);
        if (!modelCheck.allowed) {
            actualModel = modelCheck.fallbackModel;
            console.log(`[chat] 用户 ${userId.substring(0, 8)} 无 Plus 模型权限，降级为 ${actualModel}`);
        }

        // 截断历史对话轮数
        const truncatedHistory = truncateChatHistory(body.history || [], config.chat_max_context_turns);

        // 构建消息历史
        const systemPrompt = SYSTEM_PROMPT_TEMPLATE.replace('{full_text}', promptText);
        const messages: OpenAI.ChatCompletionMessageParam[] = [
            { role: 'system', content: systemPrompt },
        ];

        // 添加历史对话（使用截断后的历史）
        if (truncatedHistory && truncatedHistory.length > 0) {
            for (const msg of truncatedHistory) {
                messages.push({ role: msg.role, content: msg.content });
            }
        }

        // 添加当前问题
        messages.push({ role: 'user', content: body.question });

        // 调用 LLM API（流式），使用实际模型
        const stream = await dashscopeClient.chat.completions.create({
            model: actualModel,
            messages,
            stream: true,
            max_tokens: 4096,
            temperature: 0.7,
        });

        // 创建可读流
        const encoder = new TextEncoder();
        const readableStream = new ReadableStream({
            async start(controller) {
                try {
                    let lastUsage = null;
                    for await (const chunk of stream) {
                        const content = chunk.choices[0]?.delta?.content || '';

                        // 记录最后一个chunk的usage（通常流式API只在最后返回usage）
                        if (chunk.usage) {
                            lastUsage = chunk.usage;
                            console.log('[chat] 检测到 usage 数据:', JSON.stringify(chunk.usage));
                        }

                        if (content) {
                            // 发送 SSE 格式的数据
                            const data = `data: ${JSON.stringify({ content })}\n\n`;
                            controller.enqueue(encoder.encode(data));
                        }
                    }

                    // 流结束后更新用量统计（使用最后一个chunk的usage）
                    // 阿里云 API 可能返回 prompt_tokens/completion_tokens 或 input_tokens/output_tokens
                    const usageData = lastUsage || {};
                    const totalTokens = usageData.total_tokens || 0;
                    const inputTokens = usageData.prompt_tokens || usageData.input_tokens || 0;
                    const outputTokens = usageData.completion_tokens || usageData.output_tokens || 0;
                    let newChatTokensUsed = Number(quotaInfo.usage.chat_tokens_used);
                    let newCostTotal = Number(quotaInfo.usage.cost_total_monthly);

                    if (totalTokens > 0) {
                        // 分别计算输入和输出费用（qwen-plus输入输出价格不同）
                        const chatCost = calculateChatCost(inputTokens, outputTokens, actualModel);
                        newChatTokensUsed = Number(quotaInfo.usage.chat_tokens_used) + totalTokens;
                        newCostTotal = Number(quotaInfo.usage.cost_total_monthly) + chatCost;

                        await updateUserUsage(userId, {
                            chat_tokens_used: newChatTokensUsed,
                            cost_total_monthly: newCostTotal
                        });
                        console.log(`[chat] 用户 ${userId.substring(0, 8)} 消耗输入${inputTokens}+输出${outputTokens}=${totalTokens} tokens，成本 ${chatCost.toFixed(4)} 元`);

                        // 发送用量信息给前端
                        const usageData = {
                            __usage: {
                                totalTokens,
                                inputTokens,
                                outputTokens,
                                chatTokensUsed: newChatTokensUsed,
                                costTotal: newCostTotal,
                                model: actualModel
                            }
                        };
                        controller.enqueue(encoder.encode(`data: ${JSON.stringify(usageData)}\n\n`));
                    } else {
                        console.warn(`[chat] 未能获取 token 使用量，可能导致计量不准`);
                    }

                    // 发送完成标记
                    controller.enqueue(encoder.encode('data: [DONE]\n\n'));
                    controller.close();
                } catch (error) {
                    console.error('流式响应错误:', error);
                    controller.error(error);
                }
            },
        });

        // 返回流式响应
        return new Response(readableStream, {
            headers: {
                'Content-Type': 'text/event-stream',
                'Cache-Control': 'no-cache',
                'Connection': 'keep-alive',
                'Access-Control-Allow-Origin': '*',
            },
        });

    } catch (error) {
        console.error('聊天 API 错误:', error);
        return new Response(
            JSON.stringify({ error: '服务器内部错误' }),
            { status: 500, headers: { 'Content-Type': 'application/json' } }
        );
    }
}
