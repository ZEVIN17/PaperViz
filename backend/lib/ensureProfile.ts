/**
 * 确保用户在 profiles 表中存在
 * 用于兼容：注册时触发器未执行、或历史账号未自动建 profile 的情况
 * projects/papers 的 user_id 外键引用 profiles(id)，无 profile 时插入会报 FK 错误
 */

import { SupabaseClient } from '@supabase/supabase-js';

export async function ensureUserProfile(
    supabase: SupabaseClient,
    userId: string
): Promise<void> {
    const { error } = await supabase
        .from('profiles')
        .upsert(
            {
                id: userId,
                display_name: 'Researcher',
                updated_at: new Date().toISOString(),
            },
            { onConflict: 'id', ignoreDuplicates: true }
        );

    if (error) {
        console.error('[ensureUserProfile] upsert profiles 失败:', error);
        throw new Error(error.message || '创建用户资料失败');
    }
}
