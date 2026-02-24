/**
 * 单篇论文操作 API
 * GET    /api/papers/[id] — 获取论文详情（含元数据摘要）
 * PATCH  /api/papers/[id] — 更新论文信息
 * DELETE /api/papers/[id] — 软删除/硬删除论文
 *
 * 查询参数（GET）：
 * - includeMetadata: 是否包含结构化元数据（默认 false）
 *
 * 查询参数（DELETE）：
 * - permanent: 是否永久删除（默认 false，即软删除）
 */

import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdmin } from '@/lib/supabase';
import { deleteFile } from '@/lib/r2';
import { getUserId } from '@/lib/auth';
import { updateUserUsage, getUserUsage } from '@/lib/quota';


// GET: 获取论文详情
export async function GET(
    request: NextRequest,
    { params }: { params: { id: string } }
) {
    try {
        const paperId = params.id;
        const { searchParams } = new URL(request.url);
        const includeMetadata = searchParams.get('includeMetadata') === 'true';

        // 从 JWT 获取真实用户 ID
        const [userId, authError] = getUserId(request);
        if (authError) return authError;

        const supabase = createSupabaseAdmin();

        // 查询论文基础信息（加入 user_id 归属校验）
        const { data: paper, error } = await supabase
            .from('papers')
            .select('*')
            .eq('id', paperId)
            .eq('user_id', userId)
            .single();

        if (error || !paper) {
            return NextResponse.json(
                { error: '论文不存在或无权访问' },
                { status: 404 }
            );
        }

        // 可选：附带结构化元数据（用于逐层披露）
        let metadata = null;
        let figures = null;

        if (includeMetadata) {
            const [metaResult, figResult] = await Promise.all([
                supabase
                    .from('paper_metadata')
                    .select('id, section_type, section_title, page_start, page_end, sort_order, token_count, summary, keywords')
                    .eq('paper_id', paperId)
                    .order('sort_order', { ascending: true }),
                supabase
                    .from('paper_figures')
                    .select('id, figure_type, caption, description, page_number, sort_order')
                    .eq('paper_id', paperId)
                    .order('sort_order', { ascending: true }),
            ]);

            metadata = metaResult.data || [];
            figures = figResult.data || [];
        }

        return NextResponse.json({
            paper,
            ...(includeMetadata && { metadata, figures }),
        });

    } catch (error) {
        console.error('获取论文详情错误:', error);
        return NextResponse.json(
            { error: '服务器内部错误' },
            { status: 500 }
        );
    }
}

// PATCH: 更新论文信息
export async function PATCH(
    request: NextRequest,
    { params }: { params: { id: string } }
) {
    try {
        const paperId = params.id;
        const body = await request.json();

        // 从 JWT 获取真实用户 ID
        const [userId, authError] = getUserId(request);
        if (authError) return authError;

        const supabase = createSupabaseAdmin();

        // 允许更新的字段白名单
        const allowedFields = [
            'title', 'authors', 'year', 'status', 'progress',
            'project_id', 'full_text', 'deleted_at'
        ];
        const updateData: Record<string, unknown> = {};

        for (const field of allowedFields) {
            if (body[field] !== undefined) {
                updateData[field] = body[field];
            }
        }

        if (Object.keys(updateData).length === 0) {
            return NextResponse.json(
                { error: '没有提供要更新的字段' },
                { status: 400 }
            );
        }

        const { data: paper, error } = await supabase
            .from('papers')
            .update(updateData)
            .eq('id', paperId)
            .eq('user_id', userId)
            .select('*')
            .single();

        if (error || !paper) {
            return NextResponse.json(
                { error: '更新论文失败或无权操作' },
                { status: error ? 500 : 404 }
            );
        }

        return NextResponse.json({ paper });

    } catch (error) {
        console.error('更新论文 API 错误:', error);
        return NextResponse.json(
            { error: '服务器内部错误' },
            { status: 500 }
        );
    }
}

// DELETE: 删除论文
export async function DELETE(
    request: NextRequest,
    { params }: { params: { id: string } }
) {
    try {
        const paperId = params.id;
        const { searchParams } = new URL(request.url);
        const permanent = searchParams.get('permanent') === 'true';

        // 从 JWT 获取真实用户 ID
        const [userId, authError] = getUserId(request);
        if (authError) return authError;

        const supabase = createSupabaseAdmin();

        if (permanent) {
            // 永久删除（级联删除关联的 metadata、figures、chats、highlights、notes）
            // 1. 获取论文 file_url 以便删除 R2 文件（加入 user_id 归属校验）
            const { data: paperToDelete, error: fetchError } = await supabase
                .from('papers')
                .select('file_url')
                .eq('id', paperId)
                .eq('user_id', userId)
                .single();

            if (fetchError || !paperToDelete) {
                return NextResponse.json(
                    { error: '论文不存在或无权删除' },
                    { status: 404 }
                );
            }

            // 删除原文 PDF 的 R2 文件
            if (paperToDelete.file_url) {
                try {
                    const fileUrl = paperToDelete.file_url;
                    const keyIndex = fileUrl.indexOf('papers/');
                    if (keyIndex !== -1) {
                        const key = fileUrl.substring(keyIndex);
                        await deleteFile(key);
                    } else {
                        console.warn(`无法从 URL 解析 R2 key: ${fileUrl}`);
                    }
                } catch (r2Error) {
                    console.error('删除 R2 文件失败:', r2Error);
                }
            }

            // 删除翻译 PDF 的 R2 文件（防止孤儿文件）
            let translatedFileSizeMB = 0;
            try {
                const { data: translation } = await supabase
                    .from('paper_translations')
                    .select('translated_pdf_url, immersive_pdf_url, translated_file_size')
                    .eq('paper_id', paperId)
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
                            console.log('已删除翻译 PDF R2 文件:', key);
                        }
                    }
                    
                    // 记录翻译文件大小用于释放存储配额
                    translatedFileSizeMB = Number(translation.translated_file_size || 0) / (1024 * 1024);
                }
            } catch (transErr) {
                console.error('删除翻译 PDF R2 文件失败:', transErr);
            }

            const { error } = await supabase
                .from('papers')
                .delete()
                .eq('id', paperId)
                .eq('user_id', userId);

            if (error) {
                console.error('永久删除论文失败:', error);
                return NextResponse.json(
                    { error: '删除论文失败' },
                    { status: 500 }
                );
            }

            // 释放存储配额：原文PDF + 翻译PDF
            try {
                // 获取原文PDF文件大小
                const { data: paperData } = await supabase
                    .from('papers')
                    .select('file_size')
                    .eq('id', paperId)
                    .single();
                
                const originalFileSizeMB = Number(paperData?.file_size || 0) / (1024 * 1024);
                
                // 获取用户当前用量
                const usage = await getUserUsage(userId);
                if (usage) {
                    const totalFreedMB = originalFileSizeMB + translatedFileSizeMB;
                    if (totalFreedMB > 0) {
                        await updateUserUsage(userId, {
                            storage_used_mb: Math.max(0, Number(usage.storage_used_mb) - totalFreedMB),
                            paper_current_count: Math.max(0, usage.paper_current_count - 1)
                        });
                        console.log(`释放存储配额: 论文 ${paperId}, 释放 ${totalFreedMB.toFixed(2)} MB`);
                    }
                }
            } catch (quotaErr) {
                console.error('释放存储配额失败:', quotaErr);
            }
        } else {
            // 软删除：设置 deleted_at 时间戳
            const { error } = await supabase
                .from('papers')
                .update({ deleted_at: new Date().toISOString() })
                .eq('id', paperId)
                .eq('user_id', userId);

            if (error) {
                console.error('软删除论文失败:', error);
                return NextResponse.json(
                    { error: '删除论文失败' },
                    { status: 500 }
                );
            }
        }

        return NextResponse.json({
            success: true,
            message: permanent ? '论文已永久删除' : '论文已移至回收站'
        });

    } catch (error) {
        console.error('删除论文 API 错误:', error);
        return NextResponse.json(
            { error: '服务器内部错误' },
            { status: 500 }
        );
    }
}

