import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdmin } from '@/lib/supabase';
import { getUserId } from '@/lib/auth';

// GET: 获取项目列表
export async function GET(request: NextRequest) {
    try {
        // 从 JWT 获取真实用户 ID
        const [userId, authError] = getUserId(request);
        if (authError) return authError;

        const supabase = createSupabaseAdmin();
        const { data: projects, error } = await supabase
            .from('projects')
            .select('*')
            .eq('user_id', userId)
            .order('created_at', { ascending: false });

        if (error) {
            console.error('Fetch projects error:', error);
            return NextResponse.json({ error: 'Failed to fetch projects' }, { status: 500 });
        }

        return NextResponse.json({ projects: projects || [] });
    } catch (error) {
        console.error('Projects API Error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}

// POST: 创建新项目
export async function POST(request: NextRequest) {
    try {
        const body = await request.json();

        // 从 JWT 获取真实用户 ID
        const [userId, authError] = getUserId(request);
        if (authError) return authError;

        const { title, subtitle, color } = body;

        if (!title) {
            return NextResponse.json({ error: 'Missing title' }, { status: 400 });
        }

        const supabase = createSupabaseAdmin();
        const { data: project, error } = await supabase
            .from('projects')
            .insert({
                user_id: userId,
                title,
                subtitle: subtitle || null,
                color: color || '#782F2F'
            })
            .select()
            .single();

        if (error) {
            console.error('Create project error:', error);
            return NextResponse.json({ error: 'Failed to create project' }, { status: 500 });
        }

        return NextResponse.json({ project }, { status: 201 });
    } catch (error) {
        console.error('Create Project API Error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}

