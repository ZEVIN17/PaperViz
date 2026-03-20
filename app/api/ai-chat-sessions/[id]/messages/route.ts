import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdmin } from '../../../../../lib/supabase';

// GET: 拉取某个会话的所有消息
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
    try {
        const userId = req.headers.get('x-user-id') || 'anonymous';
        if (userId === 'anonymous') {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const sessionId = params.id;
        if (!sessionId) {
            return NextResponse.json({ error: 'Missing session ID' }, { status: 400 });
        }

        // 验证 session 是否属于该用户
        const { data: session } = await createSupabaseAdmin()
            .from('ai_chat_sessions')
            .select('id')
            .eq('id', sessionId)
            .eq('user_id', userId)
            .single();

        if (!session) {
            return NextResponse.json({ error: 'Session not found or unauthorized' }, { status: 404 });
        }

        const { data, error } = await createSupabaseAdmin()
            .from('ai_chat_messages')
            .select('role, content, created_at')
            .eq('session_id', sessionId)
            .order('created_at', { ascending: true });

        if (error) throw error;

        return NextResponse.json({ messages: data });
    } catch (e: any) {
        console.error('Fetch messages error:', e);
        return NextResponse.json({ error: 'Internal error' }, { status: 500 });
    }
}
