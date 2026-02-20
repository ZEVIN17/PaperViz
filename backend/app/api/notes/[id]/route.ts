import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdmin } from '@/lib/supabase';
import { getUserId } from '@/lib/auth';

// PATCH: 更新笔记内容
export async function PATCH(
    request: NextRequest,
    { params }: { params: { id: string } }
) {
    try {
        const id = params.id;
        const body = await request.json();
        const { content } = body;

        // 从 JWT 获取真实用户 ID
        const [userId, authError] = getUserId(request);
        if (authError) return authError;

        // 允许空内容（新建空笔记后立刻保存的场景）
        if (content === undefined || content === null) {
            return NextResponse.json({ error: '缺少 content 字段' }, { status: 400 });
        }

        const supabase = createSupabaseAdmin();

        // 强制使用 x-user-id 做归属校验
        const { data: note, error } = await supabase
            .from('notes')
            .update({ content, updated_at: new Date().toISOString() })
            .eq('id', id)
            .eq('user_id', userId)
            .select()
            .single();

        if (error) {
            console.error('更新笔记失败:', error);
            return NextResponse.json({ error: '更新笔记失败' }, { status: 500 });
        }

        return NextResponse.json({ note });
    } catch (error) {
        console.error('更新笔记 API 错误:', error);
        return NextResponse.json({ error: '服务器内部错误' }, { status: 500 });
    }
}

// DELETE: 删除笔记
export async function DELETE(
    request: NextRequest,
    { params }: { params: { id: string } }
) {
    try {
        const id = params.id;

        // 从 JWT 获取真实用户 ID
        const [userId, authError] = getUserId(request);
        if (authError) return authError;

        const supabase = createSupabaseAdmin();

        // 强制使用 x-user-id 做归属校验
        const { error } = await supabase
            .from('notes')
            .delete()
            .eq('id', id)
            .eq('user_id', userId);

        if (error) {
            console.error('删除笔记失败:', error);
            return NextResponse.json({ error: '删除笔记失败' }, { status: 500 });
        }

        return NextResponse.json({ success: true });
    } catch (error) {
        console.error('删除笔记 API 错误:', error);
        return NextResponse.json({ error: '服务器内部错误' }, { status: 500 });
    }
}
