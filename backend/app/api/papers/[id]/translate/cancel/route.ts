/**
 * POST /api/papers/[id]/translate/cancel — 取消翻译任务
 */

import { NextRequest, NextResponse } from 'next/server';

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

        const pyResp = await fetch(
            `${TRANSLATION_SERVICE_URL}/translate/cancel/${paperId}`,
            { method: 'POST' }
        );

        if (!pyResp.ok) {
            const errText = await pyResp.text();
            return NextResponse.json(
                { error: errText || '取消失败' },
                { status: pyResp.status, headers: corsHeaders }
            );
        }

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
