/**
 * 论文清理 API
 * 用于自动清理回收站中超过7天的论文
 * 
 * 调用方式：POST /api/papers/cleanup
 * 需要管理员权限（通过环境变量或内部调用）
 * 
 * 此 API 设计为由外部 cron 服务（如 GitHub Actions、Vercel Cron、supabase.com cron）定时调用
 */

import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdmin } from '@/lib/supabase';
import { deleteFile } from '@/lib/r2';
import { updateUserUsage, getUserUsage } from '@/lib/quota';

// 清理任务配置
const DAYS_BEFORE_CLEANUP = 7;

export async function POST(request: NextRequest) {
    try {
        // 验证调用来源（可选：通过 header 或环境变量验证）
        const authHeader = request.headers.get('authorization');
        const internalApiKey = process.env.CLEANUP_API_KEY;
        
        // 如果配置了 API 密钥，则验证
        if (internalApiKey && authHeader !== `Bearer ${internalApiKey}`) {
            return NextResponse.json(
                { error: '未授权访问' },
                { status: 401 }
            );
        }

        const supabase = createSupabaseAdmin();

        // 计算清理截止时间
        const cutoffDate = new Date();
        cutoffDate.setDate(cutoffDate.getDate() - DAYS_BEFORE_CLEANUP);

        // 查询需要清理的论文
        const { data: expiredPapers, error: fetchError } = await supabase
            .from('papers')
            .select('id, file_url, user_id, file_size')
            .not('deleted_at', 'is', null)
            .lt('deleted_at', cutoffDate.toISOString());

        if (fetchError) {
            console.error('查询过期论文失败:', fetchError);
            return NextResponse.json(
                { error: '查询过期论文失败' },
                { status: 500 }
            );
        }

        if (!expiredPapers || expiredPapers.length === 0) {
            return NextResponse.json({
                success: true,
                message: '没有需要清理的论文',
                cleanedCount: 0
            });
        }

        let cleanedCount = 0;
        const errors: Array<{ paperId: string; error: string }> = [];

        // 逐个清理论文
        for (const paper of expiredPapers) {
            try {
                // 获取原文PDF和翻译PDF的文件大小
                let originalFileSizeMB = Number(paper.file_size || 0) / (1024 * 1024);
                let translatedFileSizeMB = 0;

                // 1. 删除原文 PDF 的 R2 文件
                if (paper.file_url) {
                    const fileUrl = paper.file_url;
                    const keyIndex = fileUrl.indexOf('papers/');
                    if (keyIndex !== -1) {
                        const key = fileUrl.substring(keyIndex);
                        await deleteFile(key);
                    }
                }

                // 2. 删除翻译 PDF 的 R2 文件
                try {
                    const { data: translation } = await supabase
                        .from('paper_translations')
                        .select('translated_pdf_url, immersive_pdf_url, translated_file_size')
                        .eq('paper_id', paper.id)
                        .single();

                    if (translation) {
                        const urlsToDelete = [
                            translation.translated_pdf_url,
                            translation.immersive_pdf_url,
                        ].filter(Boolean);

                        for (const url of urlsToDelete) {
                            const keyIndex = url.indexOf('papers/');
                            if (keyIndex !== -1) {
                                const key = url.substring(keyIndex);
                                await deleteFile(key);
                            }
                        }
                        
                        // 获取翻译文件大小
                        translatedFileSizeMB = Number(translation.translated_file_size || 0) / (1024 * 1024);
                    }
                } catch (transErr) {
                    console.error(`删除论文 ${paper.id} 翻译 PDF 失败:`, transErr);
                    // 继续执行，不中断
                }

                // 3. 删除数据库记录（关联表通过 CASCADE 自动删除）
                const { error: deleteError } = await supabase
                    .from('papers')
                    .delete()
                    .eq('id', paper.id);

                if (deleteError) {
                    console.error(`删除论文 ${paper.id} 数据库记录失败:`, deleteError);
                    errors.push({ paperId: paper.id, error: deleteError.message });
                    continue;
                }

                // 4. 释放存储配额
                try {
                    const usage = await getUserUsage(paper.user_id);
                    if (usage) {
                        const totalFreedMB = originalFileSizeMB + translatedFileSizeMB;
                        if (totalFreedMB > 0) {
                            await updateUserUsage(paper.user_id, {
                                storage_used_mb: Math.max(0, Number(usage.storage_used_mb) - totalFreedMB),
                                paper_current_count: Math.max(0, usage.paper_current_count - 1)
                            });
                            console.log(`清理任务：释放用户 ${paper.user_id.substring(0, 8)} 存储配额 ${totalFreedMB.toFixed(2)} MB`);
                        }
                    }
                } catch (quotaErr) {
                    console.error(`释放用户 ${paper.user_id} 存储配额失败:`, quotaErr);
                }

                cleanedCount++;
                console.log(`已清理过期论文: ${paper.id}`);

            } catch (paperError) {
                console.error(`清理论文 ${paper.id} 时出错:`, paperError);
                errors.push({ 
                    paperId: paper.id, 
                    error: paperError instanceof Error ? paperError.message : '未知错误' 
                });
            }
        }

        return NextResponse.json({
            success: true,
            message: `清理完成，共清理 ${cleanedCount} 篇论文`,
            cleanedCount,
            totalExpired: expiredPapers.length,
            errors: errors.length > 0 ? errors : undefined
        });

    } catch (error) {
        console.error('清理任务执行失败:', error);
        return NextResponse.json(
            { error: '清理任务执行失败' },
            { status: 500 }
        );
    }
}

// GET 方法：查询当前有多少论文即将被清理（用于监控）
export async function GET(request: NextRequest) {
    try {
        const supabase = createSupabaseAdmin();
        
        // 计算清理截止时间
        const cutoffDate = new Date();
        cutoffDate.setDate(cutoffDate.getDate() - DAYS_BEFORE_CLEANUP);

        // 统计即将被清理的论文数量
        const { count, error } = await supabase
            .from('papers')
            .select('*', { count: 'exact', head: true })
            .not('deleted_at', 'is', null)
            .lt('deleted_at', cutoffDate.toISOString());

        if (error) {
            console.error('统计过期论文失败:', error);
            return NextResponse.json(
                { error: '统计过期论文失败' },
                { status: 500 }
            );
        }

        // 获取最早被删除的论文（用于调试）
        const { data: oldestPapers } = await supabase
            .from('papers')
            .select('id, deleted_at, title')
            .not('deleted_at', 'is', null)
            .lt('deleted_at', cutoffDate.toISOString())
            .order('deleted_at', { ascending: true })
            .limit(5);

        return NextResponse.json({
            daysBeforeCleanup: DAYS_BEFORE_CLEANUP,
            cutoffDate: cutoffDate.toISOString(),
            expiredCount: count || 0,
            oldestExpiredPapers: oldestPapers
        });

    } catch (error) {
        console.error('查询清理状态失败:', error);
        return NextResponse.json(
            { error: '查询清理状态失败' },
            { status: 500 }
        );
    }
}
