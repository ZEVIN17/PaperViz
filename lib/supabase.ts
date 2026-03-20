/**
 * Supabase 客户端配置（前端）
 * 使用 lib/env.ts 统一读取环境变量，确保变量校验一致
 */

import { createClient } from '@supabase/supabase-js';
import { env } from './env';

// 通过统一封装读取，确保变量校验与友好报错
const supabaseUrl = env.supabaseUrl();
const supabaseAnonKey = env.supabaseAnonKey();

// 创建 Supabase 客户端实例
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true
    }
});
