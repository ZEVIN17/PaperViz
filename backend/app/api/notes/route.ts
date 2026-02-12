import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdmin } from '@/lib/supabase';

export async function GET(request: NextRequest) {
    try {
        const { searchParams } = new URL(request.url);
        const paperId = searchParams.get('paperId');
        const userId = searchParams.get('userId');

        if (!paperId || !userId) {
            return NextResponse.json({ error: 'Missing paperId or userId' }, { status: 400 });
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
        const { userId, paperId, content, format } = body;

        if (!userId || !paperId || content === undefined || content === null) {
            return NextResponse.json({ error: 'Missing required fields (userId, paperId, content)' }, { status: 400 });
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

