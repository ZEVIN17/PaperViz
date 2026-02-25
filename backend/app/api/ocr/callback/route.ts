/**
 * OCR 完成回调 API
 * POST /api/ocr/callback
 * 
 * 功能：
 * 1. 接收 Python OCR 服务的回调
 * 2. 更新 papers 表的 full_text 和 status
 */

import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdmin } from '@/lib/supabase';

// 请求体类型定义
interface OCRCallbackRequest {
    paperId: string;
    text?: string;
    success: boolean;
    error?: string;
}

// 回调密钥验证（防止未授权调用）
const CALLBACK_SECRET = process.env.OCR_CALLBACK_SECRET;

export async function POST(request: NextRequest) {
    try {
        // 验证回调密钥
        const authHeader = request.headers.get('Authorization');
        // Fail-Secure: 如果环境变量未配置或密钥不匹配，直接拒绝请求
        if (!CALLBACK_SECRET || authHeader !== `Bearer ${CALLBACK_SECRET}`) {
            return NextResponse.json(
                { error: '未授权的请求或服务器配置错误' },
                { status: 401 }
            );
        }

        // 解析请求体
        const body: OCRCallbackRequest = await request.json();

        // 参数验证
        if (!body.paperId || body.success === undefined) {
            return NextResponse.json(
                { error: '缺少必要参数: paperId, success' },
                { status: 400 }
            );
        }

        const supabase = createSupabaseAdmin();

        if (body.success && body.text) {
            // OCR 成功：更新 full_text 和状态
            const { error: updateError } = await supabase
                .from('papers')
                .update({
                    full_text: body.text,
                    status: 'ready',
                })
                .eq('id', body.paperId);

            if (updateError) {
                console.error('更新论文记录失败:', updateError);
                return NextResponse.json(
                    { error: '更新论文记录失败' },
                    { status: 500 }
                );
            }

            console.log(`论文 ${body.paperId} OCR 处理完成`);
            return NextResponse.json({ success: true, message: '更新成功' });

        } else {
            // OCR 失败：更新状态为失败
            const { error: updateError } = await supabase
                .from('papers')
                .update({
                    status: 'failed',
                })
                .eq('id', body.paperId);

            if (updateError) {
                console.error('更新论文记录失败:', updateError);
                return NextResponse.json(
                    { error: '更新论文记录失败' },
                    { status: 500 }
                );
            }

            console.error(`论文 ${body.paperId} OCR 处理失败:`, body.error);
            return NextResponse.json({
                success: false,
                message: 'OCR 处理失败',
                error: body.error
            });
        }

    } catch (error) {
        console.error('OCR 回调处理错误:', error);
        return NextResponse.json(
            { error: '服务器内部错误' },
            { status: 500 }
        );
    }
}

// 处理 OPTIONS 请求（CORS 预检）
export async function OPTIONS() {
    return new NextResponse(null, {
        status: 204,
        headers: {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        },
    });
}
