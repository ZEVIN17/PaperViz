/**
 * 获取当前用户当月的用量统计
 * GET /api/user/usage
 */

import { NextRequest, NextResponse } from 'next/server';
import { getUserQuotaInfo, getUserUsage, getUserTier, UserUsageMonthly, QuotaConfig, TierCode } from '@/lib/quota';

/**
 * 将数字转换为人类友好的格式
 */
function formatTokenCount(tokens: number): string {
    if (tokens < 1000) return tokens.toString();
    if (tokens < 1000000) return `${(tokens / 1000).toFixed(1)}K`;
    return `${(tokens / 1000000).toFixed(1)}M`;
}

/**
 * 将 Token 数量转换为约可对话轮数
 */
function convertTokensToChatRounds(tokens: number, model: string = 'qwen-flash'): string {
    // 假设每轮对话平均消耗 5000 tokens (qwen-flash) 或 15000 tokens (qwen-plus)
    const tokensPerRound = model.includes('plus') ? 15000 : 5000;
    const rounds = Math.floor(tokens / tokensPerRound);
    return rounds.toString();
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
        
        const quotaInfo = await getUserQuotaInfo(userId);
        
        const { tier, config, usage, remaining, isOverCostCeil, isOverCostAlert } = quotaInfo;
        
        // 构建友好的额度展示
        const formatRemaining = (value: number, unit: string = '') => {
            if (value === -1) return '无限制';
            return `${value}${unit}`;
        };
        
        const responseData = {
            success: true,
            data: {
                // 当前层级
                tier: tier?.tier_code || 'standard',
                tierName: tier?.tier_name || '标准版',
                // 用量统计
                usage: {
                    projects: {
                        used: usage.project_current_count,
                        total: config.project_max_count === -1 ? '无限制' : config.project_max_count,
                        remaining: formatRemaining(remaining.projects),
                        percentage: config.project_max_count === -1 ? 0 : 
                            Math.round((usage.project_current_count / config.project_max_count) * 100),
                    },
                    papers: {
                        used: usage.paper_current_count,
                        total: config.paper_max_count === -1 ? '无限制' : config.paper_max_count,
                        remaining: formatRemaining(remaining.papers),
                        percentage: config.paper_max_count === -1 ? 0 : 
                            Math.round((usage.paper_current_count / config.paper_max_count) * 100),
                    },
                    storage: {
                        used: Number(usage.storage_used_mb),
                        total: config.storage_max_capacity_mb === -1 ? '无限制' : config.storage_max_capacity_mb,
                        remaining: formatRemaining(remaining.storage, ' MB'),
                        percentage: config.storage_max_capacity_mb === -1 ? 0 : 
                            Math.round((Number(usage.storage_used_mb) / config.storage_max_capacity_mb) * 100),
                    },
                    translate: {
                        papersUsed: usage.translate_papers_used,
                        papersTotal: config.translate_max_papers_monthly === -1 ? '无限制' : config.translate_max_papers_monthly,
                        papersRemaining: formatRemaining(remaining.translatePapers),
                        pagesUsed: usage.translate_pages_used,
                        pagesTotal: config.translate_max_pages_monthly === -1 ? '无限制' : config.translate_max_pages_monthly,
                        pagesRemaining: formatRemaining(remaining.translatePages, ' 页'),
                        concurrentTasks: usage.translate_running_tasks,
                        maxConcurrent: config.translate_max_concurrent_tasks,
                    },
                    chat: {
                        tokensUsed: Number(usage.chat_tokens_used),
                        tokensTotal: config.chat_max_tokens_monthly === -1 ? '无限制' : config.chat_max_tokens_monthly,
                        tokensRemaining: formatRemaining(remaining.chatTokens),
                        tokensFormatted: formatTokenCount(Number(usage.chat_tokens_used)),
                        estimatedChats: config.chat_max_tokens_monthly === -1 ? '无限制' : 
                            convertTokensToChatRounds(Number(usage.chat_tokens_used)),
                        contextTurns: usage.chat_tokens_used > 0 ? config.chat_max_context_turns : -1,
                    },
                    ocr: {
                        pagesUsed: usage.ocr_pages_used,
                        total: config.ocr_max_pages_monthly === -1 ? '无限制' : config.ocr_max_pages_monthly,
                        remaining: formatRemaining(remaining.ocrPages, ' 页'),
                        percentage: config.ocr_max_pages_monthly === -1 ? 0 : 
                            Math.round((usage.ocr_pages_used / config.ocr_max_pages_monthly) * 100),
                    },
                    cost: {
                        total: Number(usage.cost_total_monthly),
                        ceil: config.cost_ceil_monthly === -1 ? '无限制' : config.cost_ceil_monthly,
                        isOverCeil: isOverCostCeil,
                        isAlert: isOverCostAlert,
                    },
                },
                // 当前月份
                statYear: usage.stat_year,
                statMonth: usage.stat_month,
            },
        };
        
        return NextResponse.json(responseData);
    } catch (error) {
        console.error('[api/user/usage] 获取用户用量失败:', error);
        return NextResponse.json(
            { success: false, error: '服务器内部错误' },
            { status: 500 }
        );
    }
}
