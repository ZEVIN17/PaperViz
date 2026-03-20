import OpenAI from 'openai';
import { getCache, setCache } from './redis-cache';
import { env } from './env';

// 惰性初始化，避免模块顶层读取环境变量时 env 尚未加载
let _openai: OpenAI | null = null;
function getOpenAI(): OpenAI {
    if (!_openai) {
        const apiKey = env.llmApiKey();
        const baseUrl = env.llmBaseUrl();
        console.log('[getOpenAI] Initializing with baseURL:', baseUrl, 'model: qwen-flash/qwen3.5-plus');
        if (!apiKey) {
            console.error('[getOpenAI] LLM_API_KEY is empty!');
        }
        _openai = new OpenAI({
            apiKey: apiKey,
            baseURL: baseUrl,
        });
    }
    return _openai;
}

// 指数退避重试
async function withRetry<T>(fn: () => Promise<T>, maxRetries = 3): Promise<T> {
    let lastError;
    for (let i = 0; i < maxRetries; i++) {
        try {
            // 添加总体超时保护（30秒）
            const timeoutPromise = new Promise<T>((_, reject) => {
                setTimeout(() => reject(new Error('LLM API timeout')), 30000);
            });
            return await Promise.race([fn(), timeoutPromise]);
        } catch (e: any) {
            lastError = e;
            const errMsg = e.message || String(e);
            console.error(`[withRetry] Attempt ${i + 1} failed:`, errMsg);
            // 认证错误直接抛出，不重试
            if (e.status === 401 || e.status === 403 || errMsg.includes('timeout')) {
                console.error('[withRetry] Authentication error or timeout, not retrying');
                throw e;
            }
            await new Promise(res => setTimeout(res, Math.pow(2, i) * 1000));
        }
    }
    throw lastError;
}

/**
 * 快速模式模型调用 (qwen-flash)
 * @param messages - 对话消息列表
 * @param options - 配置选项
 * @param systemPrompt - 系统提示词（可选）
 * @param history - 历史消息列表（可选，会自动插入到用户问题之前）
 */
export async function callFastModel(
    messages: any[],
    options: { temperature?: number; jsonOutput?: boolean; stream?: boolean } = {},
    systemPrompt?: string,
    history: { role: string; content: string }[] = []
) {
    const { temperature = 0.7, jsonOutput = false, stream = false } = options;

    // 构建完整的消息列表
    let fullMessages: any[] = [];

    // 添加系统提示词
    if (systemPrompt) {
        fullMessages.push({ role: 'system', content: systemPrompt });
    }

    // 添加历史消息
    if (history.length > 0) {
        fullMessages = fullMessages.concat(history.map(h => ({ role: h.role, content: h.content })));
    }

    // 添加当前对话
    fullMessages = fullMessages.concat(messages);

    return withRetry(async () => {
        const req: any = {
            model: "qwen-flash",
            messages: fullMessages,
            temperature,
            stream
        };
        // 开启 stream_options 以在流式响应最后一个chunk中获取精确token用量
        if (stream) req.stream_options = { include_usage: true };
        if (jsonOutput) req.response_format = { type: "json_object" };

        console.log('[callFastModel] Calling OpenAI API, stream:', stream, 'messages count:', fullMessages.length);
        const response: any = await getOpenAI().chat.completions.create(req);
        console.log('[callFastModel] OpenAI API response received');
        if (stream) return response; // 异步流
        return response.choices[0].message.content;
    });
}

/**
 * 思考模式深度调用 (qwen3.5-plus + enable_thinking)
 * @param messages - 对话消息列表
 * @param options - 配置选项
 * @param systemPrompt - 系统提示词（可选）
 * @param history - 历史消息列表（可选，会自动插入到用户问题之前）
 */
export async function callThinkingModel(
    messages: any[],
    options: { temperature?: number; stream?: boolean } = {},
    systemPrompt?: string,
    history: { role: string; content: string }[] = []
) {
    const { temperature = 0.7, stream = true } = options;

    // 构建完整的消息列表
    let fullMessages: any[] = [];

    // 添加系统提示词
    if (systemPrompt) {
        fullMessages.push({ role: 'system', content: systemPrompt });
    }

    // 添加历史消息
    if (history.length > 0) {
        fullMessages = fullMessages.concat(history.map(h => ({ role: h.role, content: h.content })));
    }

    // 添加当前对话
    fullMessages = fullMessages.concat(messages);

    return withRetry(async () => {
        const req: any = {
            model: "qwen3.5-plus",
            messages: fullMessages,
            temperature,
            stream,
            extra_body: { enable_thinking: true }
        };
        // 开启 stream_options 以在流式响应最后一个chunk中获取精确token用量
        if (stream) req.stream_options = { include_usage: true };

        const response: any = await getOpenAI().chat.completions.create(req);
        if (stream) return response;
        return response.choices[0].message.content;
    });
}

export { getCache, setCache };
