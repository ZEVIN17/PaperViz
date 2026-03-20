/**
 * 用户 Profile API
 * GET  /api/profile — 获取当前用户资料
 * PATCH /api/profile — 更新显示名称
 */

import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdmin } from '@/lib/supabase';
import { getUserId } from '@/lib/auth';
import { ensureUserProfile } from '@/lib/ensureProfile';

// 获取用户资料
export async function GET(request: NextRequest) {
    const [userId, authError] = getUserId(request);
    if (authError) return authError;

    const supabase = createSupabaseAdmin();

    // 确保 profile 存在
    await ensureUserProfile(supabase, userId);

    const { data: profile, error } = await supabase
        .from('profiles')
        .select('id, display_name, avatar_url, created_at, updated_at')
        .eq('id', userId)
        .single();

    if (error || !profile) {
        console.error('获取用户资料失败:', error);
        return NextResponse.json({ error: '获取用户资料失败' }, { status: 500 });
    }

    // 同时获取用户邮箱（从 auth.users 表）
    const { data: { user }, error: authFetchError } = await supabase.auth.admin.getUserById(userId);

    return NextResponse.json({
        profile: {
            ...profile,
            email: user?.email || '',
        }
    });
}

// 更新用户资料
export async function PATCH(request: NextRequest) {
    const [userId, authError] = getUserId(request);
    if (authError) return authError;

    try {
        const body = await request.json();
        const { display_name } = body;

        if (display_name !== undefined && typeof display_name !== 'string') {
            return NextResponse.json({ error: '显示名称格式无效' }, { status: 400 });
        }

        const supabase = createSupabaseAdmin();

        // 构建更新数据
        const updateData: Record<string, any> = {};
        if (display_name !== undefined) updateData.display_name = display_name.trim() || 'Researcher';

        if (Object.keys(updateData).length === 0) {
            return NextResponse.json({ error: '无有效更新字段' }, { status: 400 });
        }

        const { data: profile, error } = await supabase
            .from('profiles')
            .update(updateData)
            .eq('id', userId)
            .select('id, display_name, avatar_url, created_at, updated_at')
            .single();

        if (error) {
            console.error('更新用户资料失败:', error);
            return NextResponse.json({ error: '更新失败' }, { status: 500 });
        }

        return NextResponse.json({ profile });
    } catch {
        return NextResponse.json({ error: '请求格式错误' }, { status: 400 });
    }
}

export const dynamic = 'force-dynamic';
