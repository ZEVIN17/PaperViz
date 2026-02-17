import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdmin } from '@/lib/supabase';

export async function GET(request: NextRequest) {
    try {
        const { searchParams } = new URL(request.url);
        const paperId = searchParams.get('paperId');
        const userId = searchParams.get('userId');
        const source = searchParams.get('source'); // 'original' or 'translated'

        if (!paperId || !userId) {
            return NextResponse.json({ error: 'Missing paperId or userId' }, { status: 400 });
        }

        const supabase = createSupabaseAdmin();
        let query = supabase
            .from('highlights')
            .select('*')
            .eq('paper_id', paperId)
            .eq('user_id', userId);

        // 如果指定了 source，则按 source 过滤
        if (source && (source === 'original' || source === 'translated')) {
            query = query.eq('source', source);
        }

        const { data: highlights, error } = await query.order('created_at', { ascending: true });

        if (error) {
            console.error('Fetch highlights error:', error);
            return NextResponse.json({ error: 'Failed to fetch highlights' }, { status: 500 });
        }

        return NextResponse.json({ highlights: highlights || [] });
    } catch (error) {
        console.error('Highlights API Error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        // positionData should be sent as position_data in body or mapped
        // Frontend likely sends camelCase, backend maps to snake_case if needed.
        // Or frontend sends snake_case?
        // Let's assume frontend sends camelCase and we map it here.
        const { userId, paperId, content, positionData, color, annotation, source } = body;

        if (!userId || !paperId || !positionData) {
            return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
        }

        const supabase = createSupabaseAdmin();
        const { data: highlight, error } = await supabase
            .from('highlights')
            .insert({
                user_id: userId,
                paper_id: paperId,
                content: content || '',
                position_data: positionData, // JSONB
                color: color || '#FFEB3B',
                annotation: annotation || null,
                source: source || 'original' // 默认为原文 PDF
            })
            .select()
            .single();

        if (error) {
            console.error('Create highlight error:', error);
            return NextResponse.json({ error: 'Failed to create highlight' }, { status: 500 });
        }

        return NextResponse.json({ highlight }, { status: 201 });
    } catch (error) {
        console.error('Create Highlight API Error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}

