import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdmin } from '@/lib/supabase';
import { getUserId } from '@/lib/auth';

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
            .from('highlights')
            .delete()
            .eq('id', id)
            .eq('user_id', userId);

        if (error) {
            console.error('删除高亮失败:', error);
            return NextResponse.json({ error: '删除高亮失败' }, { status: 500 });
        }

        return NextResponse.json({ success: true });
    } catch (error) {
        console.error('删除高亮 API 错误:', error);
        return NextResponse.json({ error: '服务器内部错误' }, { status: 500 });
    }
}
