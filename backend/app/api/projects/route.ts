import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdmin } from '@/lib/supabase';
import { getUserId } from '@/lib/auth';
import { getUserQuotaInfo } from '@/lib/quota';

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

        // 额度校验：检查项目数量
        const quotaInfo = await getUserQuotaInfo(userId);
        const { config, remaining, isOverCostCeil } = quotaInfo;
        
        if (isOverCostCeil) {
            return NextResponse.json(
                { 
                    success: false,
                    code: 'OVER_COST_CEILING',
                    message: '您的月度成本已达上限，高成本功能已暂停使用' 
                },
                { status: 402 }
            );
        }
        
        if (remaining.projects !== -1 && remaining.projects <= 0) {
            return NextResponse.json(
                { 
                    success: false,
                    code: 'OVER_QUOTA_PROJECT',
                    message: `您的项目数量已达上限（${config.project_max_count}个），可升级付费版本获取更多额度`,
                    data: {
                        currentTier: config.tier_code,
                        usedQuota: quotaInfo.usage.project_current_count,
                        totalQuota: config.project_max_count,
                        upgradeUrl: '/pricing'
                    }
                },
                { status: 402 }
            );
        }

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

        // 更新用量统计：项目数量+1
        const { updateUserUsage } = await import('@/lib/quota');
        await updateUserUsage(userId, {
            project_current_count: quotaInfo.usage.project_current_count + 1
        });

        return NextResponse.json({ project }, { status: 201 });
    } catch (error) {
        console.error('Create Project API Error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}

