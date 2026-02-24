/**
 * PaperViz 用户分层与额度管理系统 - 类型定义
 * 统一导出所有相关类型，供前后端共享使用
 */

// ============================================
// 用户层级相关类型
// ============================================

/** 用户层级代码 */
export type TierCode = 'standard' | 'pro' | 'ultra' | 'ultimate';

/** 层级名称映射 */
export const TierNameMap: Record<TierCode, string> = {
    standard: '标准版',
    pro: '专业版',
    ultra: '科研版',
    ultimate: '内部使用版',
};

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

/** 用户层级响应（API返回格式） */
export interface UserTierResponse {
    tier: {
        id?: string;
        tierCode: TierCode;
        tierName: string;
        isActive: boolean;
        effectiveAt: string;
        expiredAt: string;
    };
    quota: QuotaConfigResponse;
}

// ============================================
// 额度配置相关类型
// ============================================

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

/** 额度配置响应（API返回格式） */
export interface QuotaConfigResponse {
    // 基础管理额度
    projectMaxCount: number;
    paperMaxCount: number;
    noteMaxCount: number;
    // 云端存储额度
    storageMaxCapacityMb: number;
    singleFileMaxSizeMb: number;
    // PDF翻译额度
    translateMaxPapersMonthly: number;
    translateMaxPagesPerPaper: number;
    translateMaxPagesMonthly: number;
    translateMaxConcurrentTasks: number;
    // AI对话额度
    chatMaxTokensMonthly: number;
    chatMaxContextTurns: number;
    chatAllowPlusModel: boolean;
    // OCR解析额度
    ocrMaxPagesMonthly: number;
    // 基础配置
    isInternal: boolean;
    costCeilMonthly: number;
}

// ============================================
// 用量统计相关类型
// ============================================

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

/** 用量响应（API返回格式） */
export interface UserUsageResponse {
    tier: TierCode;
    tierName: string;
    usage: {
        projects: UsageItem;
        papers: UsageItem;
        storage: UsageItem;
        translate: TranslateUsage;
        chat: ChatUsage;
        ocr: UsageItem;
        cost: CostUsage;
    };
    statYear: number;
    statMonth: number;
}

/** 单项用量 */
export interface UsageItem {
    used: number;
    total: string | number;
    remaining: string | number;
    percentage: number;
}

/** 翻译用量 */
export interface TranslateUsage {
    papersUsed: number;
    papersTotal: string | number;
    papersRemaining: string | number;
    pagesUsed: number;
    pagesTotal: string | number;
    pagesRemaining: string | number;
    concurrentTasks: number;
    maxConcurrent: number;
}

/** AI对话用量 */
export interface ChatUsage {
    tokensUsed: number;
    tokensTotal: string | number;
    tokensRemaining: string | number;
    tokensFormatted: string;
    estimatedChats: string;
    contextTurns: number;
}

/** 成本用量 */
export interface CostUsage {
    total: number;
    ceil: string | number;
    isOverCeil: boolean;
    isAlert: boolean;
}

// ============================================
// 额度配置列表响应
// ============================================

/** 额度配置列表响应 */
export interface QuotaConfigListResponse {
    tiers: Array<{
        tierCode: TierCode;
        tierName: string;
        isInternal: boolean;
        projectMaxCount: number;
        paperMaxCount: number;
        noteMaxCount: number;
        storageMaxCapacityMb: number;
        singleFileMaxSizeMb: number;
        translateMaxPapersMonthly: number;
        translateMaxPagesPerPaper: number;
        translateMaxPagesMonthly: number;
        translateMaxConcurrentTasks: number;
        chatMaxTokensMonthly: number;
        chatMaxContextTurns: number;
        chatAllowPlusModel: boolean;
        ocrMaxPagesMonthly: number;
        costCeilMonthly: number;
    }>;
    features: Array<{
        key: string;
        name: string;
        standard: string | number | boolean;
        pro: string | number | boolean;
        ultra: string | number | boolean;
        ultimate: string | number | boolean;
    }>;
}

// ============================================
// 错误响应类型
// ============================================

/** 错误码 */
export type QuotaErrorCode = 
    | 'OVER_QUOTA_PROJECT'
    | 'OVER_QUOTA_PAPER'
    | 'OVER_QUOTA_FILE_SIZE'
    | 'OVER_QUOTA_STORAGE'
    | 'OVER_QUOTA_TRANSLATE_PAPERS'
    | 'OVER_QUOTA_TRANSLATE_PAGES_PER_PAPER'
    | 'OVER_QUOTA_TRANSLATE_PAGES'
    | 'OVER_QUOTA_TRANSLATE_CONCURRENT'
    | 'OVER_QUOTA_CHAT'
    | 'OVER_QUOTA_OCR'
    | 'OVER_COST_CEILING';

/** 超限错误响应 */
export interface QuotaExceededError {
    success: false;
    code: QuotaErrorCode;
    message: string;
    data: {
        currentTier: TierCode;
        usedQuota: number;
        totalQuota: number;
        upgradeUrl: string;
    };
}

/** 通用API响应 */
export interface ApiResponse<T = unknown> {
    success: boolean;
    data?: T;
    error?: string;
}

// ============================================
// 翻译队列相关类型
// ============================================

/** 翻译队列名称 */
export type TranslationQueue = 'free_queue' | 'pro_queue' | 'ultra_queue';

/** 队列配置 */
export interface QueueConfig {
    name: TranslationQueue;
    maxConcurrent: number;
    priority: number;
    timeout: number; // 分钟
}

/** 队列配置映射 */
export const QueueConfigMap: Record<TierCode, QueueConfig> = {
    standard: {
        name: 'free_queue',
        maxConcurrent: 2,
        priority: 1,
        timeout: 30,
    },
    pro: {
        name: 'pro_queue',
        maxConcurrent: 10,
        priority: 2,
        timeout: 60,
    },
    ultra: {
        name: 'ultra_queue',
        maxConcurrent: 20,
        priority: 3,
        timeout: 120,
    },
    ultimate: {
        name: 'ultra_queue',
        maxConcurrent: 20,
        priority: 3,
        timeout: 120,
    },
};

// ============================================
// 成本计算相关常量
// ============================================

/** 翻译成本：单页成本(元) */
export const TRANSLATION_COST_PER_PAGE = 0.0025;

/** AI对话成本：Qwen-Flash 每百万tokens(元) */
export const CHAT_COST_QWEN_FLASH_PER_MILLION = 0.35;

/** AI对话成本：Qwen3.5-Plus 每百万tokens(元) */
export const CHAT_COST_QWEN_PLUS_PER_MILLION = 1.4;

/** OCR成本：单页(元) */
export const OCR_COST_PER_PAGE = 0.001;

/** 成本告警阈值 */
export const COST_ALERT_THRESHOLD = 0.9;

/** 内部版用户告警阈值(元) */
export const INTERNAL_COST_ALERT_THRESHOLD = 1000;

// ============================================
// 额度使用量 API 响应类型
// ============================================

/** 存储空间用量 */
export interface QuotaUsageStorage {
    used: number;
    usedFormatted: string;
    total: number;
    totalFormatted: string;
    remaining: string;
    percentage: number;
    isUnlimited: boolean;
}

/** 翻译用量 */
export interface QuotaUsageTranslate {
    papersUsed: number;
    papersTotal: number;
    papersRemaining: string;
    pagesUsed: number;
    pagesTotal: number;
    pagesRemaining: string;
    percentage: number;
    isUnlimited: boolean;
}

/** AI对话用量 */
export interface QuotaUsageChat {
    tokensUsed: number;
    tokensUsedFormatted: string;
    tokensTotal: number;
    tokensTotalFormatted: string;
    tokensRemaining: string;
    percentage: number;
    isUnlimited: boolean;
    estimatedChats: string;
    estimatedChatsRemaining: string;
}

/** 成本状态 */
export interface QuotaUsageCost {
    total: number;
    ceil: number;
    isOverCeil: boolean;
    isAlert: boolean;
    isUnlimited: boolean;
}

/** 额度使用量 API 响应 */
export interface QuotaUsageResponse {
    storage: QuotaUsageStorage;
    translate: QuotaUsageTranslate;
    chat: QuotaUsageChat;
    cost: QuotaUsageCost;
    tier: {
        code: TierCode;
        name: string;
    };
}
