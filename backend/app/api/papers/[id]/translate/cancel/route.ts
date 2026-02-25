/**
 * POST /api/papers/[id]/translate/cancel — 取消翻译任务
 */

import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdmin } from '@/lib/supabase';
import { getUserId } from '@/lib/auth';
import { updateUserUsage } from '@/lib/quota';
import { env } from '@/lib/env';

const TRANSLATION_SERVICE_URL = process.env.TRANSLATION_SERVICE_URL || 'http://localhost:8001';

const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export async function POST(
    request: NextRequest,
    { params }: { params: { id: string } }
) {
    try {
        const paperId = params.id;
        if (!paperId) {
            return NextResponse.json(
                { error: '缺少 paperId' },
                { status: 400, headers: corsHeaders }
            );
        }

        // 从 JWT 获取真实用户 ID
        const [userId, authError] = getUserId(request);
        if (authError) return authError;

        // 校验论文归属权
        const supabase = createSupabaseAdmin();
        const { data: paper, error: paperErr } = await supabase
            .from('papers')
            .select('id')
            .eq('id', paperId)
            .eq('user_id', userId)
            .single();

        if (paperErr || !paper) {
            return NextResponse.json(
                { error: '论文不存在或无权访问' },
                { status: 404, headers: corsHeaders }
            );
        }

        // 调用 Python 服务取消翻译
        const internalApiKey = env.internalApiKey();
        const pyResp = await fetch(
            `${TRANSLATION_SERVICE_URL}/translate/cancel/${paperId}`,
            { 
                method: 'POST',
                headers: {
                    ...(internalApiKey && { 'X-Internal-Token': internalApiKey }),
                },
            }
        );

        if (!pyResp.ok) {
            const errText = await pyResp.text();
            return NextResponse.json(
                { error: errText || '取消失败' },
                { status: pyResp.status, headers: corsHeaders }
            );
        }

        // 减少运行任务数
        await updateUserUsage(userId, {
            translate_running_tasks: -1  // 使用负数减少
        });

        const result = await pyResp.json();
        return NextResponse.json(result, { headers: corsHeaders });

    } catch (error) {
        console.error('取消翻译错误:', error);
        return NextResponse.json(
            { error: '服务器内部错误' },
            { status: 500, headers: corsHeaders }
        );
    }
}

export async function OPTIONS() {
    return new NextResponse(null, { status: 204, headers: corsHeaders });
}
