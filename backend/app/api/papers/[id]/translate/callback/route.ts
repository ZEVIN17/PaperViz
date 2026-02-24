/**
 * 翻译完成回调 API
 * POST /api/papers/[id]/translate/callback
 * 
 * 功能：
 * 1. 接收 Python 翻译服务的回调
 * 2. 更新用量统计（翻译页数、运行任务数、成本）
 * 3. 处理成本告警和熔断
 */

import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdmin } from '@/lib/supabase';
import { updateUserUsage, calculateTranslationCost, COST_ALERT_THRESHOLD, INTERNAL_COST_ALERT_THRESHOLD } from '@/lib/quota';

// 请求体类型定义
interface TranslateCallbackRequest {
    paperId: string;
    status: 'completed' | 'failed' | 'cancelled';
    pagesTranslated?: number;
    translatedFileSize?: number;  // 翻译后PDF的文件大小（字节）
    error?: string;
}

// 回调密钥验证
const CALLBACK_SECRET = process.env.TRANSLATION_CALLBACK_SECRET || process.env.OCR_CALLBACK_SECRET;

export async function POST(
    request: NextRequest,
    { params }: { params: { id: string } }
) {
    try {
        // 验证回调密钥
        const authHeader = request.headers.get('Authorization');
        if (CALLBACK_SECRET && authHeader !== `Bearer ${CALLBACK_SECRET}`) {
            return NextResponse.json(
                { error: '未授权的请求' },
                { status: 401 }
            );
        }

        const paperId = params.id;
        
        // 解析请求体
        const body: TranslateCallbackRequest = await request.json();

        // 参数验证
        if (!body.paperId || !body.status) {
            return NextResponse.json(
                { error: '缺少必要参数: paperId, status' },
                { status: 400 }
            );
        }

        const supabase = createSupabaseAdmin();

        // 获取论文信息（用于获取 user_id）
        const { data: paper, error: paperErr } = await supabase
            .from('papers')
            .select('user_id')
            .eq('id', paperId)
            .single();

        if (paperErr || !paper) {
            console.error(`翻译回调：论文 ${paperId} 不存在`);
            return NextResponse.json(
                { error: '论文不存在' },
                { status: 404 }
            );
        }

        const userId = paper.user_id;

        // 根据状态更新用量
        if (body.status === 'completed' && body.pagesTranslated) {
            // 翻译成功：更新页数、减少运行任务数、计算成本
            const translationCost = calculateTranslationCost(body.pagesTranslated);
            
            // 获取当前用量
            const { data: usage } = await supabase
                .from('user_usage_monthly')
                .select('translate_pages_used, translate_running_tasks, cost_total_monthly, storage_used_mb')
                .eq('user_id', userId)
                .single();

            if (usage) {
                const newPagesUsed = (usage.translate_pages_used || 0) + body.pagesTranslated;
                const newRunningTasks = Math.max(0, (usage.translate_running_tasks || 1) - 1);
                const newCost = Number(usage.cost_total_monthly || 0) + translationCost;
                
                // 计算翻译后PDF的存储大小（MB）
                const translatedFileSizeMB = body.translatedFileSize 
                    ? Number(body.translatedFileSize) / (1024 * 1024)
                    : 0;

                // 异步更新用量（不阻塞响应）
                await updateUserUsage(userId, {
                    translate_pages_used: newPagesUsed,
                    translate_running_tasks: newRunningTasks,
                    cost_total_monthly: newCost,
                    // 翻译完成后，将翻译PDF的大小加入存储配额
                    ...(translatedFileSizeMB > 0 && {
                        storage_used_mb: Number(usage.storage_used_mb || 0) + translatedFileSizeMB
                    })
                });

                if (translatedFileSizeMB > 0) {
                    console.log(`翻译回调：论文 ${paperId} 完成，翻译PDF大小 ${translatedFileSizeMB.toFixed(2)} MB，已计入存储配额`);
                }

                // 检查是否达到成本告警阈值
                const { data: config } = await supabase
                    .from('quota_configs')
                    .select('cost_ceil_monthly, is_internal')
                    .eq('tier_code', 
                        await supabase.from('user_tiers').select('tier_code').eq('user_id', userId).single()
                            .then(r => r.data?.tier_code || 'standard')
                    )
                    .single();

                if (config) {
                    if (config.is_internal) {
                        // 内部版用户：超过阈值发告警
                        if (newCost >= INTERNAL_COST_ALERT_THRESHOLD) {
                            console.error(`[ALERT] 内部用户 ${userId} 月度成本已达 ${newCost} 元，超过告警阈值 ${INTERNAL_COST_ALERT_THRESHOLD} 元`);
                            // TODO: 发送告警通知到研发团队
                        }
                    } else if (config.cost_ceil_monthly > 0) {
                        // 付费用户：达到封顶值拦截
                        if (newCost >= Number(config.cost_ceil_monthly)) {
                            console.warn(`[CEILING] 用户 ${userId} 月度成本已达封顶值 ${config.cost_ceil_monthly} 元`);
                        }
                    }
                }

                console.log(`翻译回调：论文 ${paperId} 完成，消耗 ${body.pagesTranslated} 页，成本 ${translationCost.toFixed(4)} 元`);
            }
        } else if (body.status === 'failed' || body.status === 'cancelled') {
            // 翻译失败/取消：减少运行任务数
            const { data: usage } = await supabase
                .from('user_usage_monthly')
                .select('translate_running_tasks')
                .eq('user_id', userId)
                .single();

            if (usage) {
                await updateUserUsage(userId, {
                    translate_running_tasks: Math.max(0, (usage.translate_running_tasks || 1) - 1)
                });
            }

            console.log(`翻译回调：论文 ${paperId} ${body.status}`);
        }

        return NextResponse.json({ 
            success: true, 
            message: `翻译状态更新成功: ${body.status}` 
        });

    } catch (error) {
        console.error('翻译回调处理错误:', error);
        return NextResponse.json(
            { error: '服务器内部错误' },
            { status: 500 }
        );
    }
}

// CORS 预检
export async function OPTIONS() {
    return new NextResponse(null, {
        status: 204,
        headers: {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        },
    });
}
