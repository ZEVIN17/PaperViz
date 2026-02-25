/**
 * PaperViz 额度管理系统 - 工具函数库
 * 提供用户层级、额度配置、用量统计等核心功能
 */

import { createSupabaseAdmin } from './supabase';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { env } from './env';

// ============================================
// 类型定义
// ============================================

/** 用户层级代码 */
export type TierCode = 'standard' | 'pro' | 'ultra' | 'ultimate';

/** 用户层级信息 */
export interface UserTier {
    id: string;
    user_id: string;
    tier_code: TierCode;
    tier_name: string;
    is_active: boolean;
    effective_at: string;
    expired_at: string;
    created_at: string;
    updated_at: string;
}

/** 额度配置 */
export interface QuotaConfig {
    id: string;
    tier_code: TierCode;
    tier_name: string;
    // 基础管理额度
    project_max_count: number;
    paper_max_count: number;
    note_max_count: number;
    // 云端存储额度
    storage_max_capacity_mb: number;
    single_file_max_size_mb: number;
    // PDF翻译额度
    translate_max_papers_monthly: number;
    translate_max_pages_per_paper: number;
    translate_max_pages_monthly: number;
    translate_max_concurrent_tasks: number;
    // AI对话额度
    chat_max_tokens_monthly: number;
    chat_max_context_turns: number;
    chat_allow_plus_model: boolean;
    // OCR解析额度
    ocr_max_pages_monthly: number;
    // 基础配置
    is_internal: boolean;
    cost_ceil_monthly: number;
    created_at: string;
    updated_at: string;
}

/** 用户月度用量 */
export interface UserUsageMonthly {
    id: string;
    user_id: string;
    stat_year: number;
    stat_month: number;
    // 用量统计项
    project_current_count: number;
    paper_current_count: number;
    storage_used_mb: number;
    translate_papers_used: number;
    translate_pages_used: number;
    translate_running_tasks: number;
    chat_tokens_used: number;
    ocr_pages_used: number;
    cost_total_monthly: number;
    created_at: string;
    updated_at: string;
}

/** 额度操作日志 */
export interface QuotaOperationLog {
    id: string;
    user_id: string;
    operation_type: 'tier_change' | 'quota_used' | 'over_limit_intercept' | 'cost_alert' | 'monthly_reset';
    operation_content: Record<string, unknown>;
    client_ip: string | null;
    created_at: string;
}

/** 超限错误响应 */
export interface QuotaExceededError {
    success: false;
    code: string;
    message: string;
    data: {
        currentTier: TierCode;
        usedQuota: number;
        totalQuota: number;
        upgradeUrl: string;
    };
}

// ============================================
// 成本计算常量
// ============================================

/** 翻译成本：单页成本(元) */
export const TRANSLATION_COST_PER_PAGE = 0.0025;

/** AI对话成本：Qwen-Flash 每百万tokens(元) */
export const CHAT_COST_QWEN_FLASH_PER_MILLION = 0.35;

/** AI对话成本：Qwen3.5-Plus 输入 每百万tokens(元) */
export const CHAT_COST_QWEN_PLUS_INPUT_PER_MILLION = 4;

/** AI对话成本：Qwen3.5-Plus 输出 每百万tokens(元) */
export const CHAT_COST_QWEN_PLUS_OUTPUT_PER_MILLION = 8;

/** OCR成本：单页(元) */
export const OCR_COST_PER_PAGE = 0.001;

/** 成本告警阈值 */
export const COST_ALERT_THRESHOLD = 0.9; // 90%

/** 内部版用户告警阈值(元) */
export const INTERNAL_COST_ALERT_THRESHOLD = 1000;

// ============================================
// 核心工具函数
// ============================================

/**
 * 获取当前年月
 */
export function getCurrentYearMonth(): { year: number; month: number } {
    const now = new Date();
    return {
        year: now.getFullYear(),
        month: now.getMonth() + 1,
    };
}

/**
 * 获取服务角色 Supabase 客户端（用于绕过 RLS）
 */
function getAdminClient(): SupabaseClient {
    return createSupabaseAdmin();
}

/**
 * 获取用户客户端（遵循 RLS）
 */
export function getUserClient(accessToken: string): SupabaseClient {
    const url = env.supabaseUrl();
    return createClient(url, accessToken);
}

/**
 * 获取用户层级信息
 * @param userId 用户ID
 * @returns 用户层级配置，若无则返回默认 standard
 */
export async function getUserTier(userId: string): Promise<{
    tier: UserTier | null;
    config: QuotaConfig;
}> {
    const supabase = getAdminClient();
    const now = new Date().toISOString();

    // 查询用户层级（严格条件：已生效且未过期）
    const { data: tierData, error: tierError } = await supabase
        .from('user_tiers')
        .select('*')
        .eq('user_id', userId)
        .eq('is_active', true)
        .lte('effective_at', now)
        .gte('expired_at', now)
        .order('created_at', { ascending: false })
        .limit(1)
        .single();

    // 如果严格条件查不到，尝试查询任何激活的记录（忽略时间限制，作为 fallback）
    let tierCode: TierCode = 'standard';
    let tierRecord = tierData;

    if (tierError || !tierData) {
        console.log(`[getUserTier] 用户 ${userId.substring(0, 8)} 无严格时间范围内的有效层级 (now=${now}), 尝试查询任何激活记录`);
        const { data: fallbackData, error: fallbackError } = await supabase
            .from('user_tiers')
            .select('*')
            .eq('user_id', userId)
            .eq('is_active', true)
            .order('created_at', { ascending: false })
            .limit(1)
            .single();
        
        if (!fallbackError && fallbackData) {
            tierRecord = fallbackData;
            tierCode = fallbackData.tier_code as TierCode;
            console.log(`[getUserTier] 使用 fallback 记录: tier_code=${tierCode}, effective_at=${fallbackData.effective_at}, expired_at=${fallbackData.expired_at}`);
        } else {
            console.log(`[getUserTier] 用户 ${userId.substring(0, 8)} 无任何激活的层级记录`);
        }
    } else {
        tierCode = tierData.tier_code as TierCode;
    }

    // 查询对应的额度配置
    console.log(`[getUserTier] 用户 ${userId.substring(0, 8)} 查询配置: tier_code=${tierCode}`);
    const { data: configData, error: configError } = await supabase
        .from('quota_configs')
        .select('*')
        .eq('tier_code', tierCode)
        .single();

    if (configError || !configData) {
        // 配置不存在，返回标准版默认配置
        console.warn(`[getUserTier] 未找到 tier_code=${tierCode} 的配置，使用默认 standard 配置`);
        const defaultConfig: QuotaConfig = {
            id: '',
            tier_code: 'standard',
            tier_name: '标准版',
            project_max_count: 10,
            paper_max_count: 50,
            note_max_count: -1,
            storage_max_capacity_mb: 500,
            single_file_max_size_mb: 10,
            translate_max_papers_monthly: 5,
            translate_max_pages_per_paper: 30,
            translate_max_pages_monthly: 750,
            translate_max_concurrent_tasks: 1,
            chat_max_tokens_monthly: 25000000,
            chat_max_context_turns: 3,
            chat_allow_plus_model: false,
            ocr_max_pages_monthly: 50,
            is_internal: false,
            cost_ceil_monthly: 1,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
        };

        return {
            tier: tierData || null,
            config: defaultConfig,
        };
    }

    // 配置存在，进行一些安全检查和自动调整
    const config = configData as QuotaConfig;

    // 自动调整：pro用户的并发翻译任务数最少为2
    // 解决历史配置中pro用户并发任务数过低的问题
    if (tierCode === 'pro' && config.translate_max_concurrent_tasks < 2) {
        console.log(`[getUserTier] 调整 pro 用户并发任务数: ${config.translate_max_concurrent_tasks} -> 2`);
        config.translate_max_concurrent_tasks = 2;
    }

    // standard用户的并发任务数调整为2（最低要求）
    if (tierCode === 'standard' && config.translate_max_concurrent_tasks < 2) {
        config.translate_max_concurrent_tasks = 2;
    }

    return {
        tier: tierData,
        config,
    };
}

/**
 * 获取用户当月用量统计
 * @param userId 用户ID
 * @returns 用户当月用量
 */
export async function getUserUsage(userId: string): Promise<UserUsageMonthly | null> {
    const supabase = getAdminClient();
    const { year, month } = getCurrentYearMonth();

    const { data, error } = await supabase
        .from('user_usage_monthly')
        .select('*')
        .eq('user_id', userId)
        .eq('stat_year', year)
        .eq('stat_month', month)
        .single();

    if (error || !data) {
        return null;
    }

    return data as UserUsageMonthly;
}

/**
 * 获取用户完整的额度信息（层级+配置+用量）
 */
export async function getUserQuotaInfo(userId: string): Promise<{
    tier: UserTier | null;
    config: QuotaConfig;
    usage: UserUsageMonthly;
    remaining: {
        projects: number;
        papers: number;
        storage: number;
        translatePapers: number;
        translatePages: number;
        chatTokens: number;
        ocrPages: number;
    };
    isOverCostCeil: boolean;
    isOverCostAlert: boolean;
}> {
    const { tier, config } = await getUserTier(userId);
    const usage = await getUserUsage(userId);

    // 构建默认用量（如果不存在）
    const defaultUsage: UserUsageMonthly = {
        id: '',
        user_id: userId,
        stat_year: new Date().getFullYear(),
        stat_month: new Date().getMonth() + 1,
        project_current_count: 0,
        paper_current_count: 0,
        storage_used_mb: 0,
        translate_papers_used: 0,
        translate_pages_used: 0,
        translate_running_tasks: 0,
        chat_tokens_used: 0,
        ocr_pages_used: 0,
        cost_total_monthly: 0,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
    };

    const currentUsage = usage || defaultUsage;

    // 计算剩余额度
    const remaining = {
        projects: config.project_max_count === -1
            ? -1
            : Math.max(0, config.project_max_count - currentUsage.project_current_count),
        papers: config.paper_max_count === -1
            ? -1
            : Math.max(0, config.paper_max_count - currentUsage.paper_current_count),
        storage: config.storage_max_capacity_mb === -1
            ? -1
            : Math.max(0, config.storage_max_capacity_mb - Number(currentUsage.storage_used_mb)),
        translatePapers: config.translate_max_papers_monthly === -1
            ? -1
            : Math.max(0, config.translate_max_papers_monthly - currentUsage.translate_papers_used),
        translatePages: config.translate_max_pages_monthly === -1
            ? -1
            : Math.max(0, config.translate_max_pages_monthly - currentUsage.translate_pages_used),
        chatTokens: config.chat_max_tokens_monthly === -1
            ? -1
            : Math.max(0, Number(config.chat_max_tokens_monthly) - Number(currentUsage.chat_tokens_used)),
        ocrPages: config.ocr_max_pages_monthly === -1
            ? -1
            : Math.max(0, config.ocr_max_pages_monthly - currentUsage.ocr_pages_used),
    };

    // 检查是否超出成本封顶
    const isOverCostCeil = config.cost_ceil_monthly > 0 &&
        Number(currentUsage.cost_total_monthly) >= config.cost_ceil_monthly;

    // 检查是否达到告警阈值
    const isOverCostAlert = config.cost_ceil_monthly > 0 &&
        Number(currentUsage.cost_total_monthly) >= config.cost_ceil_monthly * COST_ALERT_THRESHOLD;

    return {
        tier,
        config,
        usage: currentUsage,
        remaining,
        isOverCostCeil,
        isOverCostAlert,
    };
}

/**
 * 更新用户用量
 */
export async function updateUserUsage(
    userId: string,
    updates: Partial<Pick<UserUsageMonthly,
        | 'project_current_count'
        | 'paper_current_count'
        | 'storage_used_mb'
        | 'translate_papers_used'
        | 'translate_pages_used'
        | 'translate_running_tasks'
        | 'chat_tokens_used'
        | 'ocr_pages_used'
        | 'cost_total_monthly'>>
): Promise<void> {
    const supabase = getAdminClient();
    const { year, month } = getCurrentYearMonth();

    // 构建更新数据
    const updateData: Record<string, unknown> = { ...updates };

    // 尝试直接更新
    const { data: updateRes, error: updateError } = await supabase
        .from('user_usage_monthly')
        .update(updateData)
        .eq('user_id', userId)
        .eq('stat_year', year)
        .eq('stat_month', month)
        .select()
        .maybeSingle();

    if (updateError) {
        console.error('[quota] 更新用量失败:', updateError);
        throw updateError;
    }

    console.log('[quota] 用量更新成功:', JSON.stringify(updates));

    // 如果未找到对应记录（如为当月通过接口第一次进行操作），则手动插入
    if (!updateRes) {
        const insertData = {
            user_id: userId,
            stat_year: year,
            stat_month: month,
            project_current_count: 0,
            paper_current_count: 0,
            storage_used_mb: 0,
            translate_papers_used: 0,
            translate_pages_used: 0,
            translate_running_tasks: 0,
            chat_tokens_used: 0,
            ocr_pages_used: 0,
            cost_total_monthly: 0,
            ...updateData
        };

        const { error: insertError } = await supabase
            .from('user_usage_monthly')
            .upsert(insertData, { onConflict: 'user_id, stat_year, stat_month' });

        if (insertError) {
            console.error('[quota] 插入月度用量记录失败:', insertError);
            throw insertError;
        }
    }
}

/**
 * 增加用户用量（原子操作）
 */
export async function incrementUserUsage(
    userId: string,
    field: keyof UserUsageMonthly,
    amount: number | bigint
): Promise<void> {
    const supabase = getAdminClient();
    const { year, month } = getCurrentYearMonth();

    // 使用 SQL 原子递增
    const { error } = await supabase.rpc('increment_usage_field', {
        p_user_id: userId,
        p_year: year,
        p_month: month,
        p_field: field,
        p_amount: amount,
    });

    if (error) {
        console.error('[quota] 增加用量失败:', error);
        throw error;
    }
}

/**
 * 记录额度操作日志
 */
export async function logQuotaOperation(
    userId: string | null,
    operationType: QuotaOperationLog['operation_type'],
    operationContent: Record<string, unknown>,
    clientIp?: string
): Promise<void> {
    const supabase = getAdminClient();

    const { error } = await supabase
        .from('quota_operation_logs')
        .insert({
            user_id: userId,
            operation_type: operationType,
            operation_content: operationContent,
            client_ip: clientIp || null,
        });

    if (error) {
        console.error('[quota] 记录操作日志失败:', error);
    }
}

// ============================================
// 额度校验函数
// ============================================

/**
 * 校验项目数量额度
 */
export function checkProjectCountQuota(
    config: QuotaConfig,
    usage: UserUsageMonthly
): { allowed: boolean; error?: QuotaExceededError } {
    if (config.project_max_count === -1) {
        return { allowed: true };
    }

    const remaining = config.project_max_count - usage.project_current_count;
    if (remaining <= 0) {
        return {
            allowed: false,
            error: createQuotaError(
                'OVER_QUOTA_PROJECT',
                '项目数量',
                config.tier_code,
                usage.project_current_count,
                config.project_max_count
            ),
        };
    }

    return { allowed: true };
}

/**
 * 校验论文数量额度
 */
export function checkPaperCountQuota(
    config: QuotaConfig,
    usage: UserUsageMonthly,
    additionalCount: number = 1
): { allowed: boolean; error?: QuotaExceededError } {
    if (config.paper_max_count === -1) {
        return { allowed: true };
    }

    const remaining = config.paper_max_count - usage.paper_current_count;
    if (remaining < additionalCount) {
        return {
            allowed: false,
            error: createQuotaError(
                'OVER_QUOTA_PAPER',
                '论文数量',
                config.tier_code,
                usage.paper_current_count + additionalCount,
                config.paper_max_count
            ),
        };
    }

    return { allowed: true };
}

/**
 * 校验单文件大小额度
 */
export function checkFileSizeQuota(
    config: QuotaConfig,
    fileSizeMB: number
): { allowed: boolean; error?: QuotaExceededError } {
    if (config.single_file_max_size_mb === -1) {
        return { allowed: true };
    }

    if (fileSizeMB > config.single_file_max_size_mb) {
        return {
            allowed: false,
            error: createQuotaError(
                'OVER_QUOTA_FILE_SIZE',
                '单文件大小',
                config.tier_code,
                fileSizeMB,
                config.single_file_max_size_mb,
                'MB'
            ),
        };
    }

    return { allowed: true };
}

/**
 * 校验存储容量额度
 */
export function checkStorageQuota(
    config: QuotaConfig,
    usage: UserUsageMonthly,
    additionalStorageMB: number
): { allowed: boolean; error?: QuotaExceededError } {
    if (config.storage_max_capacity_mb === -1) {
        return { allowed: true };
    }

    const usedStorage = Number(usage.storage_used_mb) + additionalStorageMB;
    if (usedStorage > config.storage_max_capacity_mb) {
        return {
            allowed: false,
            error: createQuotaError(
                'OVER_QUOTA_STORAGE',
                '存储容量',
                config.tier_code,
                usedStorage,
                config.storage_max_capacity_mb,
                'MB'
            ),
        };
    }

    return { allowed: true };
}

/**
 * 校验翻译额度
 */
export function checkTranslationQuota(
    config: QuotaConfig,
    usage: UserUsageMonthly,
    paperPageCount: number
): { allowed: boolean; error?: QuotaExceededError } {
    // 校验当月翻译论文数
    if (config.translate_max_papers_monthly !== -1) {
        if (usage.translate_papers_used >= config.translate_max_papers_monthly) {
            return {
                allowed: false,
                error: createQuotaError(
                    'OVER_QUOTA_TRANSLATE_PAPERS',
                    '翻译论文篇数',
                    config.tier_code,
                    usage.translate_papers_used,
                    config.translate_max_papers_monthly
                ),
            };
        }
    }

    // 校验单篇论文页数
    if (config.translate_max_pages_per_paper !== -1) {
        if (paperPageCount > config.translate_max_pages_per_paper) {
            return {
                allowed: false,
                error: createQuotaError(
                    'OVER_QUOTA_TRANSLATE_PAGES_PER_PAPER',
                    '单篇论文可翻译页数',
                    config.tier_code,
                    paperPageCount,
                    config.translate_max_pages_per_paper,
                    '页'
                ),
            };
        }
    }

    // 校验当月翻译总页数
    if (config.translate_max_pages_monthly !== -1) {
        const projectedPages = usage.translate_pages_used + paperPageCount;
        if (projectedPages > config.translate_max_pages_monthly) {
            return {
                allowed: false,
                error: createQuotaError(
                    'OVER_QUOTA_TRANSLATE_PAGES',
                    '翻译总页数',
                    config.tier_code,
                    projectedPages,
                    config.translate_max_pages_monthly,
                    '页'
                ),
            };
        }
    }

    // 校验并发任务数
    if (config.translate_max_concurrent_tasks !== -1) {
        if (usage.translate_running_tasks >= config.translate_max_concurrent_tasks) {
            return {
                allowed: false,
                error: createQuotaError(
                    'OVER_QUOTA_TRANSLATE_CONCURRENT',
                    '同时执行的翻译任务数',
                    config.tier_code,
                    usage.translate_running_tasks,
                    config.translate_max_concurrent_tasks
                ),
            };
        }
    }

    return { allowed: true };
}

/**
 * 校验 AI 对话额度
 */
export function checkChatQuota(
    config: QuotaConfig,
    usage: UserUsageMonthly,
    additionalTokens: number
): { allowed: boolean; error?: QuotaExceededError } {
    if (config.chat_max_tokens_monthly === -1) {
        return { allowed: true };
    }

    const usedTokens = Number(usage.chat_tokens_used) + additionalTokens;
    if (usedTokens > Number(config.chat_max_tokens_monthly)) {
        return {
            allowed: false,
            error: createQuotaError(
                'OVER_QUOTA_CHAT',
                'AI对话Token',
                config.tier_code,
                usedTokens,
                Number(config.chat_max_tokens_monthly)
            ),
        };
    }

    return { allowed: true };
}

/**
 * 校验 OCR 额度
 */
export function checkOCRQuota(
    config: QuotaConfig,
    usage: UserUsageMonthly,
    additionalPages: number
): { allowed: boolean; error?: QuotaExceededError } {
    if (config.ocr_max_pages_monthly === -1) {
        return { allowed: true };
    }

    const usedPages = usage.ocr_pages_used + additionalPages;
    if (usedPages > config.ocr_max_pages_monthly) {
        return {
            allowed: false,
            error: createQuotaError(
                'OVER_QUOTA_OCR',
                'OCR解析页数',
                config.tier_code,
                usedPages,
                config.ocr_max_pages_monthly,
                '页'
            ),
        };
    }

    return { allowed: true };
}

/**
 * 校验成本封顶
 */
export function checkCostCeiling(
    config: QuotaConfig,
    usage: UserUsageMonthly,
    additionalCost: number = 0
): { allowed: boolean; isAlert: boolean; error?: QuotaExceededError } {
    if (config.cost_ceil_monthly <= 0) {
        // 内部版或无限制
        return { allowed: true, isAlert: false };
    }

    const totalCost = Number(usage.cost_total_monthly) + additionalCost;
    const threshold = config.cost_ceil_monthly * COST_ALERT_THRESHOLD;

    // 达到封顶值，拦截
    if (totalCost >= config.cost_ceil_monthly) {
        return {
            allowed: false,
            isAlert: true,
            error: createQuotaError(
                'OVER_COST_CEILING',
                '月度成本',
                config.tier_code,
                totalCost,
                config.cost_ceil_monthly,
                '元'
            ),
        };
    }

    // 达到告警阈值
    if (totalCost >= threshold) {
        return { allowed: true, isAlert: true };
    }

    return { allowed: true, isAlert: false };
}

/**
 * 校验是否可以使用 Plus 模型
 */
export function checkPlusModelAccess(
    config: QuotaConfig,
    requestedModel: string
): { allowed: boolean; fallbackModel: string } {
    if (requestedModel.includes('plus') || requestedModel.includes('Plus')) {
        if (!config.chat_allow_plus_model) {
            return {
                allowed: false,
                fallbackModel: 'qwen-flash',
            };
        }
    }

    return {
        allowed: true,
        fallbackModel: requestedModel,
    };
}

// ============================================
// 辅助函数
// ============================================

/**
 * 创建超限错误响应
 */
function createQuotaError(
    code: string,
    quotaType: string,
    tierCode: TierCode,
    used: number,
    total: number,
    unit: string = ''
): QuotaExceededError {
    const tierNameMap: Record<TierCode, string> = {
        standard: '标准版',
        pro: '专业版',
        ultra: '科研版',
        ultimate: '内部使用版',
    };

    const unitStr = unit ? ` ${unit}` : '';
    return {
        success: false,
        code,
        message: `您的${quotaType}已用尽，当前层级为${tierNameMap[tierCode]}，可升级付费版本获取更多额度`,
        data: {
            currentTier: tierCode,
            usedQuota: used,
            totalQuota: total,
            upgradeUrl: '/pricing',
        },
    };
}

/**
 * 计算翻译成本
 */
export function calculateTranslationCost(pageCount: number): number {
    return pageCount * TRANSLATION_COST_PER_PAGE;
}

/**
 * 计算 AI 对话成本
 */
/**
 * 计算AI对话成本
 * @param inputTokens 输入token数量
 * @param outputTokens 输出token数量
 * @param model 模型名称
 */
export function calculateChatCost(inputTokens: number, outputTokens: number, model: string): number {
    const isPlusModel = model.includes('plus') || model.includes('Plus');
    
    if (isPlusModel) {
        // Qwen3.5-Plus: 输入和输出价格不同
        const inputCost = (inputTokens / 1000000) * CHAT_COST_QWEN_PLUS_INPUT_PER_MILLION;
        const outputCost = (outputTokens / 1000000) * CHAT_COST_QWEN_PLUS_OUTPUT_PER_MILLION;
        return inputCost + outputCost;
    } else {
        // Qwen-Flash: 统一价格
        const totalTokens = inputTokens + outputTokens;
        return (totalTokens / 1000000) * CHAT_COST_QWEN_FLASH_PER_MILLION;
    }
}

/**
 * 计算 OCR 成本
 */
export function calculateOCRCost(pageCount: number): number {
    return pageCount * OCR_COST_PER_PAGE;
}

/**
 * 获取翻译队列名称
 */
export function getTranslationQueue(tierCode: TierCode): string {
    switch (tierCode) {
        case 'standard':
            return 'free_queue';
        case 'pro':
            return 'pro_queue';
        case 'ultra':
        case 'ultimate':
            return 'ultra_queue';
        default:
            return 'free_queue';
    }
}

/**
 * 校验并截断对话历史轮数
 */
export function truncateChatHistory<T extends { role: string; content: string }>(
    messages: T[],
    maxTurns: number
): T[] {
    if (maxTurns === -1 || messages.length <= maxTurns) {
        return messages;
    }

    // 保留最新的 maxTurns 轮对话
    return messages.slice(-maxTurns * 2);
}
