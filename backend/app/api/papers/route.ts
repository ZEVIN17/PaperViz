/**
 * 论文列表与创建 API
 * GET  /api/papers — 查询当前用户的论文列表
 * POST /api/papers — 创建论文记录（不含文件上传，upload/sign 已处理）
 *
 * 查询参数：
 * - userId: 用户 ID（必需）
 * - projectId: 项目 ID（可选，筛选特定项目）
 * - status: 论文状态（可选）
 * - includeDeleted: 是否包含已删除的（可选，用于回收站）
 */

import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdmin } from '@/lib/supabase';
import { getUserId } from '@/lib/auth';

export async function GET(request: NextRequest) {
    try {
        // 从 JWT 获取真实用户 ID
        const [userId, authError] = getUserId(request);
        if (authError) return authError;

        const { searchParams } = new URL(request.url);
        const projectId = searchParams.get('projectId');
        const status = searchParams.get('status');
        const includeDeleted = searchParams.get('includeDeleted') === 'true';

        const supabase = createSupabaseAdmin();

        // 构建查询
        let query = supabase
            .from('papers')
            .select('*')
            .eq('user_id', userId)
            .order('created_at', { ascending: false });

        // 可选筛选：项目
        if (projectId) {
            query = query.eq('project_id', projectId);
        }

        // 可选筛选：状态
        if (status) {
            query = query.eq('status', status);
        }

        // 默认排除已删除的论文
        if (!includeDeleted) {
            query = query.is('deleted_at', null);
        }

        const { data: papers, error } = await query;

        if (error) {
            console.error('查询论文列表失败:', error);
            return NextResponse.json(
                { error: '查询论文列表失败' },
                { status: 500 }
            );
        }

        return NextResponse.json({ papers: papers || [] });

    } catch (error) {
        console.error('论文列表 API 错误:', error);
        return NextResponse.json(
            { error: '服务器内部错误' },
            { status: 500 }
        );
    }
}

// POST: 手动创建论文记录（补充场景，主流程走 upload/sign）
export async function POST(request: NextRequest) {
    try {
        const body = await request.json();

        // 从 JWT 获取真实用户 ID
        const [userId, authError] = getUserId(request);
        if (authError) return authError;

        if (!body.filename) {
            return NextResponse.json(
                { error: '缺少必要参数: filename' },
                { status: 400 }
            );
        }

        const supabase = createSupabaseAdmin();

        const insertData: Record<string, unknown> = {
            user_id: userId,
            filename: body.filename,
            file_url: body.fileUrl || '',
            status: body.status || 'uploading',
            title: body.title || body.filename.replace('.pdf', ''),
            authors: body.authors || null,
            year: body.year || null,
            project_id: body.projectId || null,
        };

        const { data: paper, error } = await supabase
            .from('papers')
            .insert(insertData)
            .select('*')
            .single();

        if (error) {
            console.error('创建论文记录失败:', error);
            return NextResponse.json(
                { error: '创建论文记录失败' },
                { status: 500 }
            );
        }

        return NextResponse.json({ paper }, { status: 201 });

    } catch (error) {
        console.error('创建论文 API 错误:', error);
        return NextResponse.json(
            { error: '服务器内部错误' },
            { status: 500 }
        );
    }
}

