/**
 * 论文翻译 API v3 — PDFMathTranslate (pdf2zh) Integration
 *
 * POST /api/papers/[id]/translate        — 提交翻译任务
 * GET  /api/papers/[id]/translate        — 查询翻译状态/进度/结果
 *
 * 新架构:
 * 1. 前端 POST → 此 Next.js API → Python Service → Celery → pdf2zh
 * 2. 前端 GET  → 此 Next.js API → Python Service → Supabase 查状态
 */

import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdmin } from '@/lib/supabase';

const PYTHON_SERVICE_URL = process.env.PYTHON_SERVICE_URL || 'http://localhost:8000';

const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

/**
 * POST: 提交翻译任务
 */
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

        // 解析请求体（仅支持翻译为中文 mono，不再提供双语对照）
        let mode = 'mono';
        try {
            const body = await request.json();
            if (body.mode === 'mono' || body.mode === 'dual') {
                mode = body.mode;
            }
        } catch {
            // 没有 body 或解析失败，使用默认值 mono
        }

        const supabase = createSupabaseAdmin();

        // 获取论文信息
        const { data: paper, error: paperErr } = await supabase
            .from('papers')
            .select('id, file_url, filename, status')
            .eq('id', paperId)
            .single();

        if (paperErr || !paper) {
            return NextResponse.json(
                { error: '论文不存在' },
                { status: 404, headers: corsHeaders }
            );
        }

        if (!paper.file_url) {
            return NextResponse.json(
                { error: '论文文件 URL 不可用' },
                { status: 400, headers: corsHeaders }
            );
        }

        // 检查是否已有翻译记录
        const { data: existing } = await supabase
            .from('paper_translations')
            .select('status, celery_task_id')
            .eq('paper_id', paperId)
            .single();

        if (existing?.status === 'completed') {
            return NextResponse.json({
                success: true,
                message: '翻译已完成',
                status: 'completed',
            }, { headers: corsHeaders });
        }

        if (existing?.status && ['queued', 'downloading', 'translating', 'uploading'].includes(existing.status)) {
            return NextResponse.json({
                success: true,
                message: '翻译正在进行中',
                status: existing.status,
                task_id: existing.celery_task_id,
            }, { headers: corsHeaders });
        }

        // 调用 Python 翻译编排服务
        try {
            const pyResp = await fetch(`${PYTHON_SERVICE_URL}/translate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    paper_id: paperId,
                    file_url: paper.file_url,
                    mode: mode,
                }),
            });

            if (!pyResp.ok) {
                const errText = await pyResp.text();
                console.error('Python 翻译服务调用失败:', errText);
                return NextResponse.json(
                    { error: '翻译服务暂时不可用，请稍后重试' },
                    { status: 502, headers: corsHeaders }
                );
            }

            const pyResult = await pyResp.json();
            return NextResponse.json({
                success: true,
                message: pyResult.message || '翻译任务已提交',
                status: 'queued',
                task_id: pyResult.celery_task_id,
            }, { headers: corsHeaders });

        } catch (fetchErr) {
            console.error('无法连接 Python 翻译服务:', fetchErr);
            return NextResponse.json(
                { error: '翻译服务未启动，请确保服务正在运行' },
                { status: 503, headers: corsHeaders }
            );
        }

    } catch (error) {
        console.error('翻译 API 内部错误:', error);
        return NextResponse.json(
            { error: '服务器内部错误' },
            { status: 500, headers: corsHeaders }
        );
    }
}

/**
 * GET: 查询翻译状态和结果
 */
export async function GET(
    request: NextRequest,
    { params }: { params: { id: string } }
) {
    try {
        const paperId = params.id;
        const supabase = createSupabaseAdmin();

        const { data, error } = await supabase
            .from('paper_translations')
            .select('*')
            .eq('paper_id', paperId)
            .single();

        if (error || !data) {
            return NextResponse.json({
                status: 'not_found',
                paper_id: paperId,
            }, { headers: corsHeaders });
        }

        const result: Record<string, unknown> = {
            paper_id: paperId,
            status: data.status,
            translation_mode: data.translation_mode || 'dual',
            progress: {
                percent: data.progress_percent || 0,
                current_page: data.progress_current || 0,
                total_pages: data.progress_total || 0,
            },
            translated_pdf_url: data.translated_pdf_url || data.immersive_pdf_url || null,
            error_message: data.error_message,
            translate_engine: data.translate_engine || 'pdf2zh',
            retry_count: data.retry_count || 0,
            started_at: data.started_at,
            completed_at: data.completed_at,
            created_at: data.created_at,
            updated_at: data.updated_at,
        };

        // 向后兼容: 返回旧字段名
        if (data.status === 'completed') {
            result.immersive_pdf_url = data.translated_pdf_url || data.immersive_pdf_url || '';
        }

        // 兼容旧进度字段
        result.total_paragraphs = data.total_paragraphs || data.progress_total || 0;
        result.translated_count = data.translated_count || data.progress_current || 0;

        return NextResponse.json(result, { headers: corsHeaders });

    } catch (error) {
        console.error('查询翻译状态错误:', error);
        return NextResponse.json(
            { error: '服务器内部错误' },
            { status: 500, headers: corsHeaders }
        );
    }
}

// CORS 预检
export async function OPTIONS() {
    return new NextResponse(null, { status: 204, headers: corsHeaders });
}
