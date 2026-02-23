/**
 * 获取全量层级的额度配置表（用于定价页展示）
 * GET /api/user/quota/config
 */

import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdmin } from '@/lib/supabase';
import { QuotaConfig, TierCode } from '@/lib/quota';

export async function GET(request: NextRequest) {
    try {
        const supabase = createSupabaseAdmin();
        
        // 查询所有额度配置
        const { data, error } = await supabase
            .from('quota_configs')
            .select('*')
            .order('tier_code');
        
        if (error) {
            console.error('[api/user/quota/config] 查询额度配置失败:', error);
            return NextResponse.json(
                { success: false, error: '获取额度配置失败' },
                { status: 500 }
            );
        }
        
        // 转换数据格式
        const tiers = (data || []).map((config: QuotaConfig) => ({
            tierCode: config.tier_code,
            tierName: config.tier_name,
            isInternal: config.is_internal,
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
            // 成本封顶
            costCeilMonthly: config.cost_ceil_monthly,
        }));
        
        const responseData = {
            success: true,
            data: {
                tiers,
                // 功能对比列表（用于定价页展示）
                features: [
                    {
                        key: 'projects',
                        name: '项目数量',
                        standard: 10,
                        pro: '无限制',
                        ultra: '无限制',
                        ultimate: '无限制',
                    },
                    {
                        key: 'papers',
                        name: '论文藏书量',
                        standard: 50,
                        pro: '无限制',
                        ultra: '无限制',
                        ultimate: '无限制',
                    },
                    {
                        key: 'notes',
                        name: '笔记数量',
                        standard: '无限制',
                        pro: '无限制',
                        ultra: '无限制',
                        ultimate: '无限制',
                    },
                    {
                        key: 'storage',
                        name: '云端存储',
                        standard: '500 MB',
                        pro: '1 GB',
                        ultra: '10 GB',
                        ultimate: '50 GB',
                    },
                    {
                        key: 'fileSize',
                        name: '单文件大小',
                        standard: '10 MB',
                        pro: '50 MB',
                        ultra: '100 MB',
                        ultimate: '100 MB',
                    },
                    {
                        key: 'translate',
                        name: '每月翻译',
                        standard: '5篇/750页',
                        pro: '25篇/750页',
                        ultra: '50篇/2500页',
                        ultimate: '无限制',
                    },
                    {
                        key: 'translateConcurrent',
                        name: '并发翻译',
                        standard: '1个任务',
                        pro: '1个任务',
                        ultra: '2个任务',
                        ultimate: '3个任务',
                    },
                    {
                        key: 'chat',
                        name: 'AI对话额度',
                        standard: '25M Tokens',
                        pro: '150M Tokens',
                        ultra: '200M Tokens',
                        ultimate: '无限制',
                    },
                    {
                        key: 'chatContext',
                        name: '上下文轮数',
                        standard: '3轮',
                        pro: '8轮',
                        ultra: '15轮',
                        ultimate: '无限制',
                    },
                    {
                        key: 'plusModel',
                        name: '深度思考模型',
                        standard: false,
                        pro: true,
                        ultra: true,
                        ultimate: true,
                    },
                    {
                        key: 'ocr',
                        name: 'OCR解析',
                        standard: '50页/月',
                        pro: '200页/月',
                        ultra: '500页/月',
                        ultimate: '无限制',
                    },
                    {
                        key: 'costCeiling',
                        name: '月度成本封顶',
                        standard: '1元',
                        pro: '10元',
                        ultra: '30元',
                        ultimate: '无限制',
                    },
                ],
            },
        };
        
        return NextResponse.json(responseData);
    } catch (error) {
        console.error('[api/user/quota/config] 获取额度配置失败:', error);
        return NextResponse.json(
            { success: false, error: '服务器内部错误' },
            { status: 500 }
        );
    }
}
