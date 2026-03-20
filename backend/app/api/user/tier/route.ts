/**
 * 获取当前用户的层级信息
 * GET /api/user/tier
 */

import { NextRequest, NextResponse } from 'next/server';
import { getUserTier, TierCode, QuotaConfig, UserTier } from '@/lib/quota';

export async function GET(request: NextRequest) {
    try {
        const userId = request.headers.get('x-user-id');
        
        if (!userId) {
            return NextResponse.json(
                { success: false, error: '未授权访问' },
                { status: 401 }
            );
        }
        
        const { tier, config } = await getUserTier(userId);
        
        // 构建响应数据
        const responseData = {
            success: true,
            data: {
                tier: tier ? {
                    id: tier.id,
                    tierCode: tier.tier_code,
                    tierName: tier.tier_name,
                    isActive: tier.is_active,
                    effectiveAt: tier.effective_at,
                    expiredAt: tier.expired_at,
                } : {
                    tierCode: 'standard',
                    tierName: '标准版',
                    isActive: true,
                },
                quota: {
                    // 基础管理额度
                    projectMaxCount: config.project_max_count,
                    paperMaxCount: config.paper_max_count,
                    noteMaxCount: config.note_max_count,
                    // 云端存储额度
                    storageMaxCapacityMb: config.storage_max_capacity_mb,
                    singleFileMaxSizeMb: config.single_file_max_size_mb,
                    // PDF翻译额度
                    translateMaxPapersMonthly: config.translate_max_papers_monthly,
                    translateMaxPagesPerPaper: config.translate_max_pages_per_paper,
                    translateMaxPagesMonthly: config.translate_max_pages_monthly,
                    translateMaxConcurrentTasks: config.translate_max_concurrent_tasks,
                    // AI对话额度
                    chatMaxTokensMonthly: config.chat_max_tokens_monthly,
                    chatMaxContextTurns: config.chat_max_context_turns,
                    chatAllowPlusModel: config.chat_allow_plus_model,
                    // OCR解析额度
                    ocrMaxPagesMonthly: config.ocr_max_pages_monthly,
                    // 基础配置
                    isInternal: config.is_internal,
                    costCeilMonthly: config.cost_ceil_monthly,
                },
            },
        };
        
        return NextResponse.json(responseData);
    } catch (error) {
        console.error('[api/user/tier] 获取用户层级失败:', error);
        return NextResponse.json(
            { success: false, error: '服务器内部错误' },
            { status: 500 }
        );
    }
}
