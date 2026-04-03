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
import { getUserId } from '@/lib/auth';
import { getUserQuotaInfo, updateUserUsage, getTranslationQueue } from '@/lib/quota';
import { env } from '@/lib/env';
import { rateLimit } from '@/lib/redis-cache';

const TRANSLATION_SERVICE_URL = process.env.TRANSLATION_SERVICE_URL || 'http://localhost:8001';

const corsHeaders = {
    'Access-Control-Allow-Origin': 'https://paperviz.top',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

/**
 * 获取客户端 IP 地址
 */
function getClientIp(request: NextRequest): string {
    const forwarded = request.headers.get('x-forwarded-for');
    if (forwarded) {
        return forwarded.split(',')[0].trim();
    }
    return request.ip || 'unknown';
}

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

        // 从 JWT 获取真实用户 ID
        const [userId, authError] = getUserId(request);
        if (authError) return authError;

        // 获取客户端 IP 用于限流
        const clientIp = getClientIp(request);

        // 高风险修复：添加限流保护
        // 1. 用户级别限流：每分钟最多 2 次翻译请求
        const userRateLimitKey = `translate_user:${userId}`;
        const isUserAllowed = await rateLimit(userRateLimitKey, 2, 60);
        if (!isUserAllowed) {
            console.warn(`[translate] 用户 ${userId.substring(0, 8)} 请求过于频繁，已被限流`);
            return NextResponse.json(
                {
                    success: false,
                    code: 'RATE_LIMIT_EXCEEDED',
                    message: '您的请求过于频繁，请稍后再试'
                },
                { status: 429, headers: corsHeaders }
            );
        }

        // 2. IP 级别限流：每分钟最多 5 次翻译请求（防止同一 IP 多个账号刷请求）
        if (clientIp && clientIp !== 'unknown') {
            const ipRateLimitKey = `translate_ip:${clientIp}`;
            const isIpAllowed = await rateLimit(ipRateLimitKey, 5, 60);
            if (!isIpAllowed) {
                console.warn(`[translate] IP ${clientIp} 请求过于频繁，已被限流`);
                return NextResponse.json(
                    {
                        success: false,
                        code: 'RATE_LIMIT_EXCEEDED',
                        message: '您的请求过于频繁，请稍后再试'
                    },
                    { status: 429, headers: corsHeaders }
                );
            }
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

        // 获取论文信息（加入 user_id 归属校验）
        const { data: paper, error: paperErr } = await supabase
            .from('papers')
            .select('id, file_url, filename, status')
            .eq('id', paperId)
            .eq('user_id', userId)
            .single();

        if (paperErr || !paper) {
            return NextResponse.json(
                { error: '论文不存在或无权访问' },
                { status: 404, headers: corsHeaders }
            );
        }

        if (!paper.file_url) {
            return NextResponse.json(
                { error: '论文文件 URL 不可用' },
                { status: 400, headers: corsHeaders }
            );
        }

        // 额度校验
        const quotaInfo = await getUserQuotaInfo(userId);
        const { config, remaining, isOverCostCeil } = quotaInfo;

        // 添加日志排查402错误
        console.log(`[translate] 用户 ${userId.substring(0, 8)} 额度检查: tier=${config.tier_code}, isOverCostCeil=${isOverCostCeil}, cost=${quotaInfo.usage.cost_total_monthly}, costCeil=${config.cost_ceil_monthly}`);
        console.log(`[translate] 翻译额度: translatePapers=${remaining.translatePapers}/${config.translate_max_papers_monthly}, translatePages=${remaining.translatePages}/${config.translate_max_pages_monthly}, running=${quotaInfo.usage.translate_running_tasks}/${config.translate_max_concurrent_tasks}`);

        if (isOverCostCeil) {
            console.log(`[translate] 拦截原因: 成本达上限`);
            return NextResponse.json(
                {
                    success: false,
                    code: 'OVER_COST_CEILING',
                    message: '您的月度成本已达上限，高成本功能已暂停使用'
                },
                { status: 402, headers: corsHeaders }
            );
        }

        // 检查是否已有翻译记录
        const { data: existing } = await supabase
            .from('paper_translations')
            .select('status, celery_task_id, translation_mode, progress_total')
            .eq('paper_id', paperId)
            .single();

        // ----------------------------------------------------
        // 先检查是否已有翻译记录，如果有且有效，则直接返回（不需要校验翻译额度）
        // ----------------------------------------------------
        // 只有当状态完成且模式匹配时，才直接返回结果
        if (existing?.status === 'completed' && existing.translation_mode === mode) {
            return NextResponse.json({
                success: true,
                message: '翻译已完成',
                status: 'completed',
            }, { headers: corsHeaders });
        }

        // 如果正在进行中，且模式匹配，则返回进度
        if (existing?.status && ['queued', 'downloading', 'translating', 'uploading'].includes(existing.status)) {
            // 如果请求模式与正在进行的模式匹配，不扣费直接返回状态
            if (existing.translation_mode === mode) {
                return NextResponse.json({
                    success: true,
                    message: '翻译正在进行中',
                    status: existing.status,
                    task_id: existing.celery_task_id,
                }, { headers: corsHeaders });
            }
        }

        // 获取论文页数（ paper_translations 或估算）
        let pageCount = 30; // 默认估算
        if (existing?.progress_total) {
            pageCount = existing.progress_total;
        }

        // 额度校验：翻译论文篇数
        if (remaining.translatePapers !== -1 && remaining.translatePapers <= 0) {
            console.log(`[translate] 拦截原因: 翻译论文篇数用尽 (used=${quotaInfo.usage.translate_papers_used}, max=${config.translate_max_papers_monthly})`);
            return NextResponse.json(
                {
                    success: false,
                    code: 'OVER_QUOTA_TRANSLATE_PAPERS',
                    message: `您的翻译论文篇数已达上限（${config.translate_max_papers_monthly}篇/月），可升级订阅方案获取更多额度`,
                    data: {
                        currentTier: config.tier_code,
                        usedQuota: quotaInfo.usage.translate_papers_used,
                        totalQuota: config.translate_max_papers_monthly,
                        upgradeUrl: '/pricing'
                    }
                },
                { status: 402, headers: corsHeaders }
            );
        }

        // 额度校验：单篇论文页数
        if (config.translate_max_pages_per_paper !== -1 && pageCount > config.translate_max_pages_per_paper) {
            console.log(`[translate] 拦截原因: 单篇论文页数超限 (pageCount=${pageCount}, max=${config.translate_max_pages_per_paper})`);
            return NextResponse.json(
                {
                    success: false,
                    code: 'OVER_QUOTA_TRANSLATE_PAGES_PER_PAPER',
                    message: `该论文页数（${pageCount}页）超过单篇限制（${config.translate_max_pages_per_paper}页）`,
                    data: {
                        currentTier: config.tier_code,
                        usedQuota: pageCount,
                        totalQuota: config.translate_max_pages_per_paper,
                        upgradeUrl: '/pricing'
                    }
                },
                { status: 402, headers: corsHeaders }
            );
        }

        // 额度校验：当月翻译总页数
        if (remaining.translatePages !== -1 && pageCount > remaining.translatePages) {
            console.log(`[translate] 拦截原因: 翻译页数不足 (pageCount=${pageCount}, remaining=${remaining.translatePages}, max=${config.translate_max_pages_monthly})`);
            return NextResponse.json(
                {
                    success: false,
                    code: 'OVER_QUOTA_TRANSLATE_PAGES',
                    message: `当月翻译页数额度不足，还剩 ${remaining.translatePages} 页`,
                    data: {
                        currentTier: config.tier_code,
                        usedQuota: quotaInfo.usage.translate_pages_used + pageCount,
                        totalQuota: config.translate_max_pages_monthly,
                        upgradeUrl: '/pricing'
                    }
                },
                { status: 402, headers: corsHeaders }
            );
        }

        // 额度校验：并发任务数
        if (config.translate_max_concurrent_tasks !== -1 &&
            quotaInfo.usage.translate_running_tasks >= config.translate_max_concurrent_tasks) {
            console.log(`[translate] 拦截原因: 并发任务满 (running=${quotaInfo.usage.translate_running_tasks}, max=${config.translate_max_concurrent_tasks})`);
            return NextResponse.json(
                {
                    success: false,
                    code: 'OVER_QUOTA_TRANSLATE_CONCURRENT',
                    message: `您已有 ${quotaInfo.usage.translate_running_tasks} 个翻译任务正在进行，达到并发上限`,
                    data: {
                        currentTier: config.tier_code,
                        usedQuota: quotaInfo.usage.translate_running_tasks,
                        totalQuota: config.translate_max_concurrent_tasks,
                        upgradeUrl: '/pricing'
                    }
                },
                { status: 402, headers: corsHeaders }
            );
        }

        // 获取用户层级对应的翻译队列
        const queueName = getTranslationQueue(config.tier_code);
        console.log(`[translate] 用户 ${userId.substring(0, 8)} 使用队列: ${queueName}`);

        // 调用 Python 翻译编排服务
        const internalApiKey = env.internalApiKey();
        try {
            const pyResp = await fetch(`${TRANSLATION_SERVICE_URL}/translate`, {
                method: 'POST',
                headers: { 
                    'Content-Type': 'application/json',
                    ...(internalApiKey && { 'X-Internal-Token': internalApiKey }),
                },
                body: JSON.stringify({
                    paper_id: paperId,
                    file_url: paper.file_url,
                    mode: mode,
                    queue: queueName,  // 传递队列名称
                    user_id: userId,  // 传递用户ID，用于任务完成后递减并发计数
                }),
            });

            if (!pyResp.ok) {
                console.error('Translation service call failed:', await pyResp.text());
                return NextResponse.json(
                    { error: 'AI 翻译服务暂时繁忙，请稍后重试' },
                    { status: 502, headers: corsHeaders }
                );
            }

            const pyResult = await pyResp.json();

            // 更新用量统计：翻译论文篇数+1，页数+pageCount（预扣），运行任务数+1
            await updateUserUsage(userId, {
                translate_papers_used: quotaInfo.usage.translate_papers_used + 1,
                translate_pages_used: quotaInfo.usage.translate_pages_used + pageCount,
                translate_running_tasks: quotaInfo.usage.translate_running_tasks + 1
            });

            return NextResponse.json({
                success: true,
                message: pyResult.message || '翻译任务已提交',
                status: 'queued',
                task_id: pyResult.celery_task_id,
            }, { headers: corsHeaders });

        } catch (fetchErr: unknown) {
            const errMsg = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
            console.error('Failed to connect to translation service:', errMsg);

            return NextResponse.json(
                { error: '无法连接到 AI 翻译服务，请联系管理员或稍后重试' },
                { status: 503, headers: corsHeaders }
            );
        }

    } catch (error) {
        console.error('Translation API Internal Error:', error);
        return NextResponse.json(
            { error: '服务内部错误，请重试' },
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

        // 从 JWT 获取真实用户 ID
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
            return NextResponse.json({
                error: '论文不存在或无权访问',
            }, { status: 404, headers: corsHeaders });
        }

        const { data, error } = await supabase
            .from('paper_translations')
            .select('*')
            .eq('paper_id', paperId)
            .single();

        if (error || !data) {
            return NextResponse.json({
                success: false,
                status: 'not_found',
                paper_id: paperId,
            }, { status: 404, headers: corsHeaders });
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
