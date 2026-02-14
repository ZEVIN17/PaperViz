/**
 * 论文翻译 API (v2)
 * POST /api/papers/[id]/translate  — 触发全文翻译（代理到 Python 服务）
 * GET  /api/papers/[id]/translate  — 查询翻译状态和结果
 *
 * 新流程：
 * 1. 前端点击"确认翻译" → POST 此接口
 * 2. 此接口获取论文 file_url，转发给 Python translation service
 * 3. Python 服务异步执行：下载 PDF → PyMuPDF 提取 → qwen-flash 翻译 → 存入 DB
 * 4. 前端轮询 GET 此接口查看进度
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
 * POST: 触发全文翻译
 */
export async function POST(
    request: NextRequest,
    { params }: { params: { id: string } }
) {
    try {
        const paperId = params.id;
        if (!paperId) {
            return NextResponse.json({ error: '缺少 paperId' }, { status: 400, headers: corsHeaders });
        }

        const supabase = createSupabaseAdmin();

        // 1. 获取论文信息（主要是 file_url）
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

        // 2. 检查是否已有翻译记录
        const { data: existing } = await supabase
            .from('paper_translations')
            .select('status')
            .eq('paper_id', paperId)
            .single();

        if (existing?.status === 'completed') {
            return NextResponse.json({
                success: true,
                message: '翻译已完成',
                status: 'completed',
            }, { headers: corsHeaders });
        }

        if (existing?.status === 'translating' || existing?.status === 'extracting') {
            return NextResponse.json({
                success: true,
                message: '翻译正在进行中',
                status: existing.status,
            }, { headers: corsHeaders });
        }

        // 3. 调用 Python 翻译服务
        try {
            const pyResp = await fetch(`${PYTHON_SERVICE_URL}/translate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    paper_id: paperId,
                    file_url: paper.file_url,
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
                message: pyResult.message || '翻译任务已启动',
                status: 'extracting',
            }, { headers: corsHeaders });

        } catch (fetchErr) {
            console.error('无法连接 Python 翻译服务:', fetchErr);
            return NextResponse.json(
                { error: '翻译服务未启动，请确保 Python 服务正在运行' },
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

        const result: any = {
            paper_id: paperId,
            status: data.status,
            total_paragraphs: data.total_paragraphs || 0,
            translated_count: data.translated_count || 0,
            model: data.model,
            error_message: data.error_message,
            schema_version: data.schema_version || 'v1',
            created_at: data.created_at,
            updated_at: data.updated_at,
        };

        // 完成时返回全部双轨数据
        if (data.status === 'completed') {
            // blocks (translated_paragraphs)
            if (data.translated_paragraphs) {
                let paragraphs = data.translated_paragraphs;
                if (typeof paragraphs === 'string') {
                    try {
                        paragraphs = JSON.parse(paragraphs);
                    } catch {
                        paragraphs = [];
                    }
                }
                result.paragraphs = paragraphs;
            }

            // Markdown 双轨
            result.markdown_content = data.markdown_content || '';
            result.markdown_zh = data.markdown_zh || '';
            result.figure_urls = data.figure_urls || [];

            // 兼容旧数据：从 source_paragraphs 补齐
            if (!result.schema_version || result.schema_version === 'v1') {
                const sourceMeta = data.source_paragraphs;
                if (sourceMeta && typeof sourceMeta === 'object' && !Array.isArray(sourceMeta)) {
                    result.schema_version = sourceMeta.schema_version || 'v1';
                    if (!result.figure_urls?.length) {
                        result.figure_urls = sourceMeta.figure_urls || [];
                    }
                }
            }
        }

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

