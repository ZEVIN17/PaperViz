/**
 * 单条通知 API
 * PATCH /api/notifications/[id] — 标记单条通知已读
 */

import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdmin } from '@/lib/supabase';
import { getUserId } from '@/lib/auth';

export async function PATCH(
    request: NextRequest,
    { params }: { params: { id: string } }
) {
    const [userId, authError] = getUserId(request);
    if (authError) return authError;

    const notificationId = params.id;
    if (!notificationId) {
        return NextResponse.json({ error: '缺少通知 ID' }, { status: 400 });
    }

    const supabase = createSupabaseAdmin();

    // 先验证通知归属
    const { data: notification, error: fetchError } = await supabase
        .from('notifications')
        .select('id, user_id')
        .eq('id', notificationId)
        .eq('user_id', userId)
        .single();

    if (fetchError || !notification) {
        return NextResponse.json({ error: '通知不存在或无权访问' }, { status: 404 });
    }

    // 标记已读
    const { error: updateError } = await supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('id', notificationId);

    if (updateError) {
        console.error('标记通知已读失败:', updateError);
        return NextResponse.json({ error: '操作失败' }, { status: 500 });
    }

    return NextResponse.json({ success: true });
}

export const dynamic = 'force-dynamic';
