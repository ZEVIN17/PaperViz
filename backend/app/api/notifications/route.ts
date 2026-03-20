/**
 * 通知 API
 * GET  /api/notifications — 获取当前用户的通知列表
 * PATCH /api/notifications — 全部标记已读
 */

import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdmin } from '@/lib/supabase';
import { getUserId } from '@/lib/auth';

// 获取通知列表
export async function GET(request: NextRequest) {
    const [userId, authError] = getUserId(request);
    if (authError) return authError;

    const supabase = createSupabaseAdmin();

    const { data: notifications, error } = await supabase
        .from('notifications')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(50);

    if (error) {
        console.error('获取通知列表失败:', error);
        return NextResponse.json({ error: '获取通知失败' }, { status: 500 });
    }

    return NextResponse.json({ notifications: notifications || [] });
}

// 全部标记已读
export async function PATCH(request: NextRequest) {
    const [userId, authError] = getUserId(request);
    if (authError) return authError;

    try {
        const body = await request.json();

        if (body.action === 'read-all') {
            const supabase = createSupabaseAdmin();

            const { error } = await supabase
                .from('notifications')
                .update({ is_read: true })
                .eq('user_id', userId)
                .eq('is_read', false);

            if (error) {
                console.error('全部标记已读失败:', error);
                return NextResponse.json({ error: '操作失败' }, { status: 500 });
            }

            return NextResponse.json({ success: true });
        }

        return NextResponse.json({ error: '无效的操作' }, { status: 400 });
    } catch {
        return NextResponse.json({ error: '请求格式错误' }, { status: 400 });
    }
}

export const dynamic = 'force-dynamic';
