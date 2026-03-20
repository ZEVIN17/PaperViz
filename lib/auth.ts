/**
 * 权限校验工具函数
 * 
 * 提供从 JWT 中获取用户 ID、校验资源归属等功能。
 * 所有业务接口应通过此模块获取当前用户身份，而非信任前端传入的 userId。
 */

import { NextRequest, NextResponse } from 'next/server';
import { SupabaseClient } from '@supabase/supabase-js';

/**
 * 从请求头中获取经中间件校验后的用户 ID（x-user-id）
 * 如果不存在则返回 401 错误响应
 * 
 * @returns [userId, null] 成功时
 * @returns [null, NextResponse] 失败时（返回 401 响应）
 */
export function getUserId(request: NextRequest): [string, null] | [null, NextResponse] {
    const userId = request.headers.get('x-user-id');
    if (!userId) {
        return [
            null,
            NextResponse.json({ error: '未授权访问' }, { status: 401 }),
        ];
    }
    return [userId, null];
}

/**
 * 校验论文是否属于当前用户
 * 
 * @returns 论文数据（如果校验通过），否则返回 null
 */
export async function requirePaperOwnership(
    supabase: SupabaseClient,
    paperId: string,
    userId: string
): Promise<{ data: any; error: NextResponse | null }> {
    const { data: paper, error } = await supabase
        .from('papers')
        .select('*')
        .eq('id', paperId)
        .eq('user_id', userId)
        .single();

    if (error || !paper) {
        return {
            data: null,
            error: NextResponse.json(
                { error: '论文不存在或无权访问' },
                { status: 404 }
            ),
        };
    }

    return { data: paper, error: null };
}

/**
 * 校验项目是否属于当前用户
 * 
 * @returns 项目数据（如果校验通过），否则返回 null
 */
export async function requireProjectOwnership(
    supabase: SupabaseClient,
    projectId: string,
    userId: string
): Promise<{ data: any; error: NextResponse | null }> {
    const { data: project, error } = await supabase
        .from('projects')
        .select('*')
        .eq('id', projectId)
        .eq('user_id', userId)
        .single();

    if (error || !project) {
        return {
            data: null,
            error: NextResponse.json(
                { error: '项目不存在或无权访问' },
                { status: 404 }
            ),
        };
    }

    return { data: project, error: null };
}
