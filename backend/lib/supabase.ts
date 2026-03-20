/**
 * Supabase 客户端配置（后端）
 * 提供服务端和客户端两种客户端实例
 * 支持通过代理访问海外 Supabase 实例
 *
 * 统一通过 lib/env.ts 读取环境变量
 */

import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { env } from './env';

// 代理配置：为 Supabase 的 HTTP 请求提供代理支持
const proxyUrl = process.env.HTTPS_PROXY || process.env.HTTP_PROXY;
let proxyFetchFn: typeof globalThis.fetch | undefined;

if (proxyUrl) {
    try {
        const agent = new HttpsProxyAgent(proxyUrl);
        proxyFetchFn = ((url: any, init?: any) => {
            return globalThis.fetch(url, { ...init, agent } as any);
        }) as typeof globalThis.fetch;
    } catch {
        // 代理不可用时回退到直连
    }
}

/**
 * 客户端 Supabase 实例（使用匿名密钥）
 * 用于客户端请求，遵循 RLS 策略
 */
export function createSupabaseClient(): SupabaseClient {
    const url = env.supabaseUrl();
    const anonKey = env.supabaseAnonKey();

    return createClient(url, anonKey, {
        ...(proxyFetchFn ? { global: { fetch: proxyFetchFn } } : {}),
    });
}

/**
 * 服务端 Supabase 实例（使用服务角色密钥）
 * 用于后端操作，绕过 RLS 策略
 * 请谨慎使用，仅在必要时调用
 */
export function createSupabaseAdmin(): SupabaseClient {
    const url = env.supabaseUrl();
    const serviceRoleKey = env.supabaseServiceRoleKey();

    return createClient(url, serviceRoleKey, {
        auth: {
            autoRefreshToken: false,
            persistSession: false,
        },
        ...(proxyFetchFn ? { global: { fetch: proxyFetchFn } } : {}),
    });
}

/**
 * 数据库表类型定义
 */
export interface Profile {
    id: string;
    usage_limit: number;
    is_pro: boolean;
    display_name: string | null;
    avatar_url: string | null;
    created_at: string;
    updated_at: string;
}

export interface Project {
    id: string;
    user_id: string;
    title: string;
    subtitle: string | null;
    color: string;
    created_at: string;
    updated_at: string;
}

export type PaperStatus = 'uploading' | 'processing' | 'ready' | 'failed';

export interface Paper {
    id: string;
    project_id: string | null;
    user_id: string;
    file_url: string;
    filename: string;
    full_text: string | null;
    status: PaperStatus;
    authors: string | null;
    year: number | null;
    progress: number;
    created_at: string;
    updated_at: string;
}

export interface Chat {
    id: string;
    paper_id: string;
    user_id: string;
    role: 'user' | 'assistant';
    content: string;
    created_at: string;
}

export interface Highlight {
    id: string;
    paper_id: string;
    user_id: string;
    position_data: Record<string, unknown>;
    content: string | null;
    annotation: string | null;
    color: string;
    created_at: string;
    updated_at: string;
}
