/**
 * 论文结构化元数据 API
 * GET  /api/papers/[id]/metadata — 获取论文的结构化章节数据
 * POST /api/papers/[id]/metadata — 批量写入章节解析结果（供 Python 服务调用）
 *
 * 此 API 是逐层披露机制的核心数据入口：
 * - Python OCR 服务解析完论文后，调用 POST 写入分段数据
 * - 前端 AI 对话时，调用 GET 获取所需层级的上下文
 *
 * GET 查询参数：
 * - sections: 逗号分隔的 section_type（可选，如 "abstract,introduction"）
 * - summaryOnly: 仅返回摘要和 token 数，不返回全文（用于 Level 0/1 对话）
 */

import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdmin } from '@/lib/supabase';
import { getUserId } from '@/lib/auth';

const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

// GET: 查询论文元数据
export async function GET(
    request: NextRequest,
    { params }: { params: { id: string } }
) {
    try {
        const paperId = params.id;
        const { searchParams } = new URL(request.url);
        const sections = searchParams.get('sections');
        const summaryOnly = searchParams.get('summaryOnly') === 'true';

        // 从 JWT 获取真实用户 ID 并校验论文归属
        const [userId, authError] = getUserId(request);
        if (authError) return authError;

        const supabase = createSupabaseAdmin();

        // 先校验论文归属
        const { data: paper, error: paperErr } = await supabase
            .from('papers')
            .select('id')
            .eq('id', paperId)
            .eq('user_id', userId)
            .single();

        if (paperErr || !paper) {
            return NextResponse.json(
                { error: '论文不存在或无权访问' },
                { status: 404 }
            );
        }

        // 确定查询字段：summaryOnly 时不返回 content 全文，节省带宽
        const selectFields = summaryOnly
            ? 'id, section_type, section_title, page_start, page_end, sort_order, token_count, summary, keywords'
            : '*';

        let query = supabase
            .from('paper_metadata')
            .select(selectFields)
            .eq('paper_id', paperId)
            .order('sort_order', { ascending: true });

        // 可选：筛选特定章节类型
        if (sections) {
            const sectionList = sections.split(',').map(s => s.trim());
            query = query.in('section_type', sectionList);
        }

        const { data: metadata, error } = await query;

        if (error) {
            console.error('查询论文元数据失败:', error);
            return NextResponse.json(
                { error: '查询元数据失败' },
                { status: 500 }
            );
        }

        // 同时查询图表元数据
        const { data: figures } = await supabase
            .from('paper_figures')
            .select('*')
            .eq('paper_id', paperId)
            .order('sort_order', { ascending: true });

        return NextResponse.json({
            metadata: metadata || [],
            figures: figures || [],
            totalSections: metadata?.length || 0,
            totalFigures: figures?.length || 0,
        });

    } catch (error) {
        console.error('元数据 API 错误:', error);
        return NextResponse.json(
            { error: '服务器内部错误' },
            { status: 500 }
        );
    }
}

// POST: 批量写入章节解析结果（供 Python 服务调用）
export async function POST(
    request: NextRequest,
    { params }: { params: { id: string } }
) {
    try {
        const paperId = params.id;
        const body = await request.json();

        // 验证回调密钥（与 OCR 回调相同的安全机制）
        const callbackSecret = process.env.OCR_CALLBACK_SECRET;
        const authHeader = request.headers.get('Authorization');
        // Fail-Secure: 如果环境变量未配置或密钥不匹配，直接拒绝请求
        if (!callbackSecret || authHeader !== `Bearer ${callbackSecret}`) {
            return NextResponse.json(
                { error: '未授权的请求或服务器配置错误' },
                { status: 401 }
            );
        }

        const supabase = createSupabaseAdmin();

        // 写入章节元数据
        if (body.sections && Array.isArray(body.sections)) {
            // 先清除旧数据（幂等操作）
            await supabase
                .from('paper_metadata')
                .delete()
                .eq('paper_id', paperId);

            // 批量插入新数据
            const sectionRows = body.sections.map((section: any, index: number) => ({
                paper_id: paperId,
                section_type: section.type || 'custom',
                section_title: section.title || null,
                content: section.content || '',
                page_start: section.pageStart || null,
                page_end: section.pageEnd || null,
                sort_order: index,
                token_count: section.tokenCount || Math.ceil((section.content || '').length / 4),
            }));

            const { error: metaError } = await supabase
                .from('paper_metadata')
                .insert(sectionRows);

            if (metaError) {
                console.error('写入元数据失败:', metaError);
                return NextResponse.json(
                    { error: '写入元数据失败' },
                    { status: 500 }
                );
            }
        }

        // 写入图表元数据
        if (body.figures && Array.isArray(body.figures)) {
            await supabase
                .from('paper_figures')
                .delete()
                .eq('paper_id', paperId);

            const figureRows = body.figures.map((fig: any, index: number) => ({
                paper_id: paperId,
                figure_type: fig.type || 'figure',
                caption: fig.caption || null,
                page_number: fig.pageNumber || null,
                position_data: fig.positionData || null,
                sort_order: index,
            }));

            const { error: figError } = await supabase
                .from('paper_figures')
                .insert(figureRows);

            if (figError) {
                console.error('写入图表元数据失败:', figError);
                // 不影响主流程，仅记录错误
            }
        }

        return NextResponse.json({
            success: true,
            message: '元数据写入成功',
            sectionsCount: body.sections?.length || 0,
            figuresCount: body.figures?.length || 0,
        });

    } catch (error) {
        console.error('元数据写入 API 错误:', error);
        return NextResponse.json(
            { error: '服务器内部错误' },
            { status: 500 }
        );
    }
}

// CORS 预检
export async function OPTIONS() {
    return new NextResponse(null, { status: 204, headers: corsHeaders });
}
