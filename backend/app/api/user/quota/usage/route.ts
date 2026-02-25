/**
 * 用户额度使用量 API
 * GET /api/user/quota/usage
 * 
 * 专门用于前端展示：
 * - 存储空间使用量
 * - 翻译页数使用量
 * - AI对话Tokens使用量
 */

import { NextRequest, NextResponse } from 'next/server';
import { getUserQuotaInfo } from '@/lib/quota';

/**
 * 格式化存储大小为人类可读格式
 */
function formatStorageSize(mb: number): string {
    if (mb < 1024) {
        return `${mb.toFixed(0)} MB`;
    }
    return `${(mb / 1024).toFixed(0)} GB`;
}

/**
 * 格式化Token数量
 * 使用 K (千), 万 (1万=10K), M (百万)
 */
function formatTokens(tokens: number): string {
    if (tokens < 1000) return tokens.toString();
    if (tokens < 10000) return `${(tokens / 1000).toFixed(0)}K`;
    // 1万及以上，使用"万"单位
    if (tokens < 1000000) return `${(tokens / 10000).toFixed(0)}万`;
    // 100万及以上，使用"M"单位
    return `${(tokens / 1000000).toFixed(1)}M`;
}

/**
 * 将Token转换为约可对话轮数
 */
function convertTokensToChatRounds(tokens: number): number {
    // 假设每轮对话平均消耗 5000 tokens
    const tokensPerRound = 5000;
    return Math.floor(tokens / tokensPerRound);
}

export async function GET(request: NextRequest) {
    try {
        const userId = request.headers.get('x-user-id');

        if (!userId) {
            return NextResponse.json(
                { success: false, error: '未授权访问' },
                { status: 401 }
            );
        }

        const { config, usage, remaining, isOverCostCeil, isOverCostAlert } = await getUserQuotaInfo(userId);

        console.log('[quota/usage] 返回数据 - chat_tokens_used:', usage.chat_tokens_used, 'cost_total_monthly:', usage.cost_total_monthly);

        // 构建前端展示所需的额度数据
        const responseData = {
            success: true,
            data: {
                // 存储空间
                storage: {
                    used: Number(usage.storage_used_mb),
                    usedFormatted: formatStorageSize(Number(usage.storage_used_mb)),
                    total: config.storage_max_capacity_mb,
                    totalFormatted: config.storage_max_capacity_mb === -1
                        ? '无限制'
                        : formatStorageSize(config.storage_max_capacity_mb),
                    remaining: remaining.storage === -1
                        ? '无限制'
                        : formatStorageSize(remaining.storage),
                    percentage: config.storage_max_capacity_mb === -1
                        ? 0
                        : Math.round((Number(usage.storage_used_mb) / config.storage_max_capacity_mb) * 100),
                    isUnlimited: config.storage_max_capacity_mb === -1,
                },
                // 翻译页数
                translate: {
                    papersUsed: usage.translate_papers_used,
                    papersTotal: config.translate_max_papers_monthly,
                    papersRemaining: remaining.translatePapers === -1
                        ? '无限制'
                        : remaining.translatePapers.toString(),
                    pagesUsed: usage.translate_pages_used,
                    pagesTotal: config.translate_max_pages_monthly,
                    pagesRemaining: remaining.translatePages === -1
                        ? '无限制'
                        : remaining.translatePages.toString(),
                    percentage: config.translate_max_pages_monthly === -1
                        ? 0
                        : Math.round((usage.translate_pages_used / config.translate_max_pages_monthly) * 100),
                    isUnlimited: config.translate_max_pages_monthly === -1,
                },
                // AI对话 Tokens
                chat: {
                    tokensUsed: Number(usage.chat_tokens_used),
                    tokensUsedFormatted: formatTokens(Number(usage.chat_tokens_used)),
                    tokensTotal: config.chat_max_tokens_monthly,
                    tokensTotalFormatted: config.chat_max_tokens_monthly === -1
                        ? '无限制'
                        : formatTokens(Number(config.chat_max_tokens_monthly)),
                    tokensRemaining: remaining.chatTokens === -1
                        ? '无限制'
                        : formatTokens(remaining.chatTokens),
                    percentage: config.chat_max_tokens_monthly === -1
                        ? 0
                        : Math.round((Number(usage.chat_tokens_used) / Number(config.chat_max_tokens_monthly)) * 100),
                    isUnlimited: config.chat_max_tokens_monthly === -1,
                    // 额外信息：约可对话轮数
                    estimatedChats: config.chat_max_tokens_monthly === -1
                        ? '无限制'
                        : convertTokensToChatRounds(Number(usage.chat_tokens_used)).toString(),
                    estimatedChatsRemaining: remaining.chatTokens === -1
                        ? '无限制'
                        : convertTokensToChatRounds(remaining.chatTokens).toString(),
                },
                // 成本状态
                cost: {
                    total: Number(usage.cost_total_monthly),
                    ceil: config.cost_ceil_monthly,
                    isOverCeil: isOverCostCeil,
                    isAlert: isOverCostAlert,
                    isUnlimited: config.cost_ceil_monthly === -1,
                },
                // 当前层级信息
                tier: {
                    code: config.tier_code,
                    name: config.tier_name,
                },
            },
        };

        return NextResponse.json(responseData);
    } catch (error) {
        console.error('[api/user/quota/usage] 获取额度使用量失败:', error);
        return NextResponse.json(
            { success: false, error: '服务器内部错误' },
            { status: 500 }
        );
    }
}
