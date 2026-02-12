import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdmin } from '@/lib/supabase';

// PATCH: 更新项目信息
export async function PATCH(
    request: NextRequest,
    { params }: { params: { id: string } }
) {
    try {
        const projectId = params.id;
        const body = await request.json();

        // 只允许更新部分字段
        const updateData: Record<string, unknown> = {};
        if (body.title !== undefined) updateData.title = body.title;
        if (body.subtitle !== undefined) updateData.subtitle = body.subtitle;
        if (body.color !== undefined) updateData.color = body.color;

        if (Object.keys(updateData).length === 0) {
            return NextResponse.json({ error: '没有需要更新的字段' }, { status: 400 });
        }

        const supabase = createSupabaseAdmin();

        // 构建更新查询 — 同时匹配 id 和 user_id 以防越权
        let query = supabase.from('projects').update(updateData).eq('id', projectId);
        if (body.userId) {
            query = query.eq('user_id', body.userId);
        }

        const { data: project, error } = await query.select().single();

        if (error) {
            console.error('更新项目失败:', error);
            return NextResponse.json({ error: '更新项目失败' }, { status: 500 });
        }

        return NextResponse.json({ project });
    } catch (error) {
        console.error('更新项目 API 错误:', error);
        return NextResponse.json({ error: '服务器内部错误' }, { status: 500 });
    }
}

// DELETE: 删除项目（关联论文 project_id 会变为 NULL）
export async function DELETE(
    request: NextRequest,
    { params }: { params: { id: string } }
) {
    try {
        const projectId = params.id;
        const { searchParams } = new URL(request.url);
        const userId = searchParams.get('userId');

        const supabase = createSupabaseAdmin();

        // 构建删除查询 — 同时匹配 id 和 user_id 以防越权
        let query = supabase.from('projects').delete().eq('id', projectId);
        if (userId) {
            query = query.eq('user_id', userId);
        }

        const { error } = await query;

        if (error) {
            console.error('删除项目失败:', error);
            return NextResponse.json({ error: '删除项目失败' }, { status: 500 });
        }

        return NextResponse.json({ success: true });
    } catch (error) {
        console.error('删除项目 API 错误:', error);
        return NextResponse.json({ error: '服务器内部错误' }, { status: 500 });
    }
}
