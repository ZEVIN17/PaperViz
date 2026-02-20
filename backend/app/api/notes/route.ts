import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdmin } from '@/lib/supabase';
import { getUserId } from '@/lib/auth';

export async function GET(request: NextRequest) {
    try {
        // 从 JWT 获取真实用户 ID
        const [userId, authError] = getUserId(request);
        if (authError) return authError;

        const { searchParams } = new URL(request.url);
        const paperId = searchParams.get('paperId');

        if (!paperId) {
            return NextResponse.json({ error: 'Missing paperId' }, { status: 400 });
        }

        const supabase = createSupabaseAdmin();
        const { data: notes, error } = await supabase
            .from('notes')
            .select('*')
            .eq('paper_id', paperId)
            .eq('user_id', userId)
            .order('created_at', { ascending: false }); // Newest first

        if (error) {
            console.error('Fetch notes error:', error);
            return NextResponse.json({ error: 'Failed to fetch notes' }, { status: 500 });
        }

        return NextResponse.json({ notes: notes || [] });
    } catch (error) {
        console.error('Notes API Error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();

        // 从 JWT 获取真实用户 ID
        const [userId, authError] = getUserId(request);
        if (authError) return authError;

        const { paperId, content, format } = body;

        if (!paperId || content === undefined || content === null) {
            return NextResponse.json({ error: 'Missing required fields (paperId, content)' }, { status: 400 });
        }

        const supabase = createSupabaseAdmin();
        const { data: note, error } = await supabase
            .from('notes')
            .insert({
                user_id: userId,
                paper_id: paperId,
                content,
                format: format || 'tiptap_json'
            })
            .select()
            .single();

        if (error) {
            console.error('Create note error:', error);
            return NextResponse.json({ error: 'Failed to create note' }, { status: 500 });
        }

        return NextResponse.json({ note }, { status: 201 });
    } catch (error) {
        console.error('Create Note API Error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}

