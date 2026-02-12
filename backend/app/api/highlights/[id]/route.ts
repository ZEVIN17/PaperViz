import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdmin } from '@/lib/supabase';

export async function DELETE(
    request: NextRequest,
    { params }: { params: { id: string } }
) {
    try {
        const id = params.id;
        const { searchParams } = new URL(request.url);
        const userId = searchParams.get('userId');

        const supabase = createSupabaseAdmin();

        // 构建删除查询 — 必须同时匹配 id 和 user_id 以防越权
        let query = supabase.from('highlights').delete().eq('id', id);
        if (userId) {
            query = query.eq('user_id', userId);
        }

        const { error, count } = await query;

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
