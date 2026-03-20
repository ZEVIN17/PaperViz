import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdmin } from '../../../lib/supabase';
import { callFastModel } from '../../../lib/llm';
import { rateLimit } from '../../../lib/redis-cache';

// GET: 获取用户的所以会话列表
export async function GET(req: NextRequest) {
    try {
        const userId = req.headers.get('x-user-id') || 'anonymous';
        if (userId === 'anonymous') {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const url = new URL(req.url);
        const paperId = url.searchParams.get('paperId');

        if (!paperId) {
            return NextResponse.json({ error: 'Missing paperId' }, { status: 400 });
        }

        const { data, error } = await createSupabaseAdmin()
            .from('ai_chat_sessions')
            .select('id, title, preview, created_at')
            .eq('paper_id', paperId)
            .eq('user_id', userId)
            .order('updated_at', { ascending: false });

        if (error) throw error;

        // 格式化兼容前端 ChatSession interface
        const formatted = data.map((d: any) => ({
            id: d.id,
            title: d.title,
            preview: d.preview || 'New Conversation',
            date: new Date(d.created_at).toLocaleString()
        }));

        return NextResponse.json({ sessions: formatted });
    } catch (e: any) {
        console.error('Fetch sessions error:', e);
        console.error('Error stack:', e.stack);
        const errorMessage = e.message || 'Internal error';
        const isTimeout = errorMessage.includes('timeout') || errorMessage.includes('ETIMEDOUT');
        
        return NextResponse.json({ 
            error: errorMessage,
            debug: { isTimeout }
        }, { status: isTimeout ? 504 : 500 });
    }
}

// POST: 创建新会话
export async function POST(req: NextRequest) {
    try {
        const userId = req.headers.get('x-user-id') || 'anonymous';
        if (userId === 'anonymous') {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        // 获取客户端 IP 用于限流
        const forwarded = req.headers.get('x-forwarded-for');
        const clientIp = forwarded ? forwarded.split(',')[0].trim() : (req.ip || 'unknown');

        // 高风险修复：添加严格限流保护
        // 1. 用户级别限流：每分钟最多 2 次
        const isAllowed = await rateLimit(`chat_session_user:${userId}`, 2, 60);
        if (!isAllowed) {
            console.warn(`[ai-chat-sessions] 用户 ${userId.substring(0, 8)} 请求过于频繁，已被限流`);
            return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
        }

        // 2. IP 级别限流：每分钟最多 5 次
        if (clientIp && clientIp !== 'unknown') {
            const isIpAllowed = await rateLimit(`chat_session_ip:${clientIp}`, 5, 60);
            if (!isIpAllowed) {
                console.warn(`[ai-chat-sessions] IP ${clientIp} 请求过于频繁，已被限流`);
                return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
            }
        }

        const { paperId, initialQuery } = await req.json();
        if (!paperId || !initialQuery) {
            return NextResponse.json({ error: 'Missing paperId or initialQuery' }, { status: 400 });
        }

        // 使用 LLM 总结标题
        const prompt = `
请将以下用户的提问高度总结为不超过 15 个字的简短标题，不要带有任何标点符号。
用户的提问："${initialQuery}"
        `;
        let title = '新会话';
        try {
            const llmRes = await callFastModel([{ role: 'user', content: prompt }]);
            if (llmRes && typeof llmRes === 'string') {
                title = llmRes.trim().substring(0, 30);
            }
        } catch (e) {
            console.error('Generate title failed', e);
            // 降级使用截断
            title = initialQuery.substring(0, 15);
        }

        const { data, error } = await createSupabaseAdmin()
            .from('ai_chat_sessions')
            .insert({
                paper_id: paperId,
                user_id: userId,
                title: title,
                preview: initialQuery.substring(0, 100)
            })
            .select('id, title, preview, created_at')
            .single();

        if (error) throw error;

        return NextResponse.json({
            session: {
                id: data.id,
                title: data.title,
                preview: data.preview,
                date: new Date(data.created_at).toLocaleString()
            }
        });
    } catch (e: any) {
        console.error('Create session error:', e);
        console.error('Error stack:', e.stack);
        console.error('Error cause:', e.cause);
        
        const errorMessage = e.message || 'Internal error';
        const isTimeout = errorMessage.includes('timeout') || errorMessage.includes('ETIMEDOUT');
        
        return NextResponse.json({ 
            error: errorMessage,
            debug: { isTimeout }
        }, { status: isTimeout ? 504 : 500 });
    }
}

// DELETE: 批量删除会话
export async function DELETE(req: NextRequest) {
    try {
        const userId = req.headers.get('x-user-id') || 'anonymous';
        if (userId === 'anonymous') {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const { sessionIds } = await req.json();
        if (!sessionIds || !Array.isArray(sessionIds) || sessionIds.length === 0) {
            return NextResponse.json({ error: 'Missing sessionIds array' }, { status: 400 });
        }

        const { error } = await createSupabaseAdmin()
            .from('ai_chat_sessions')
            .delete()
            .eq('user_id', userId)
            .in('id', sessionIds);

        if (error) throw error;

        return NextResponse.json({ success: true });
    } catch (e: any) {
        console.error('Delete sessions error:', e);
        return NextResponse.json({ error: 'Internal error' }, { status: 500 });
    }
}
