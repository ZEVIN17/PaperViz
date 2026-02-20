import OpenAI from 'openai';
import { getCache, setCache } from './redis-cache';

const apiKey = process.env.DASHSCOPE_API_KEY || process.env.QWEN_API_KEY || '';
const openai = new OpenAI({
    apiKey,
    baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
});

// 指数退避重试
async function withRetry<T>(fn: () => Promise<T>, maxRetries = 3): Promise<T> {
    let lastError;
    for (let i = 0; i < maxRetries; i++) {
        try {
            return await fn();
        } catch (e: any) {
            lastError = e;
            // 认证错误直接抛出，不重试
            if (e.status === 401 || e.status === 403) throw e;
            await new Promise(res => setTimeout(res, Math.pow(2, i) * 1000));
        }
    }
    throw lastError;
}

/**
 * 快速模式模型调用 (qwen-flash)
 */
export async function callFastModel(
    messages: any[],
    options: { temperature?: number; jsonOutput?: boolean; stream?: boolean } = {}
) {
    const { temperature = 0.7, jsonOutput = false, stream = false } = options;
    return withRetry(async () => {
        const req: any = {
            model: "qwen-flash",
            messages,
            temperature,
            stream
        };
        if (jsonOutput) req.response_format = { type: "json_object" };

        const response: any = await openai.chat.completions.create(req);
        if (stream) return response; // 异步流
        return response.choices[0].message.content;
    });
}

/**
 * 思考模式深度调用 (qwen3.5-plus + enable_thinking)
 */
export async function callThinkingModel(
    messages: any[],
    options: { temperature?: number; stream?: boolean } = {}
) {
    const { temperature = 0.7, stream = true } = options;
    return withRetry(async () => {
        const req: any = {
            model: "qwen3.5-plus",
            messages,
            temperature,
            stream,
            extra_body: { enable_thinking: true }
        };

        const response: any = await openai.chat.completions.create(req);
        if (stream) return response;
        return response.choices[0].message.content;
    });
}

export { getCache, setCache };
