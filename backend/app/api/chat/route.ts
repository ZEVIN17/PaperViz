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

        if (!fullText) {
            return new Response(
                JSON.stringify({ error: '论文文本尚未就绪，请等待 OCR 处理完成' }),
                { status: 400, headers: { 'Content-Type': 'application/json' } }
            );
        }

        // 构建消息历史
        const systemPrompt = SYSTEM_PROMPT_TEMPLATE.replace('{full_text}', fullText);
        const messages: OpenAI.ChatCompletionMessageParam[] = [
            { role: 'system', content: systemPrompt },
        ];

        // 添加历史对话
        if (body.history && body.history.length > 0) {
            for (const msg of body.history) {
                messages.push({ role: msg.role, content: msg.content });
            }
        }

        // 添加当前问题
        messages.push({ role: 'user', content: body.question });

        // 调用 LLM API（流式），使用 env.ts 统一读取模型名
        const stream = await dashscopeClient.chat.completions.create({
            model: env.llmModel(),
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
                    for await (const chunk of stream) {
                        const content = chunk.choices[0]?.delta?.content || '';
                        if (content) {
                            // 发送 SSE 格式的数据
                            const data = `data: ${JSON.stringify({ content })}\n\n`;
                            controller.enqueue(encoder.encode(data));
                        }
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
