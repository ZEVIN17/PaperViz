import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdmin } from '@/lib/supabase';
import { getUserId } from '@/lib/auth';

// PATCH: 更新项目信息
export async function PATCH(
    request: NextRequest,
    { params }: { params: { id: string } }
) {
    try {
        const projectId = params.id;
        const body = await request.json();

        // 从 JWT 获取真实用户 ID
        const [userId, authError] = getUserId(request);
        if (authError) return authError;

        // 只允许更新部分字段
        const updateData: Record<string, unknown> = {};
        if (body.title !== undefined) updateData.title = body.title;
        if (body.subtitle !== undefined) updateData.subtitle = body.subtitle;
        if (body.color !== undefined) updateData.color = body.color;

        if (Object.keys(updateData).length === 0) {
            return NextResponse.json({ error: '没有需要更新的字段' }, { status: 400 });
        }

        const supabase = createSupabaseAdmin();

        // 强制使用 x-user-id 做归属校验
        const { data: project, error } = await supabase
            .from('projects')
            .update(updateData)
            .eq('id', projectId)
            .eq('user_id', userId)
            .select()
            .single();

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

        // 从 JWT 获取真实用户 ID
        const [userId, authError] = getUserId(request);
        if (authError) return authError;

        const supabase = createSupabaseAdmin();

        // 强制使用 x-user-id 做归属校验
        const { error } = await supabase
            .from('projects')
            .delete()
            .eq('id', projectId)
            .eq('user_id', userId);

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
