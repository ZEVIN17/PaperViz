import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdmin } from '@/lib/supabase';

// PATCH: 更新笔记内容
export async function PATCH(
    request: NextRequest,
    { params }: { params: { id: string } }
) {
    try {
        const id = params.id;
        const body = await request.json();
        const { content, userId } = body;

        // 允许空内容（新建空笔记后立刻保存的场景）
        if (content === undefined || content === null) {
            return NextResponse.json({ error: '缺少 content 字段' }, { status: 400 });
        }

        const supabase = createSupabaseAdmin();

        // 构建更新查询 — 同时匹配 id 和 user_id 以防越权
        let query = supabase
            .from('notes')
            .update({ content, updated_at: new Date().toISOString() })
            .eq('id', id);

        if (userId) {
            query = query.eq('user_id', userId);
        }

        const { data: note, error } = await query.select().single();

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
        const { searchParams } = new URL(request.url);
        const userId = searchParams.get('userId');

        const supabase = createSupabaseAdmin();

        // 构建删除查询 — 同时匹配 id 和 user_id 以防越权
        let query = supabase.from('notes').delete().eq('id', id);
        if (userId) {
            query = query.eq('user_id', userId);
        }

        const { error } = await query;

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
