/**
 * PaperViz 前端 API 客户端
 * 统一管理所有后端 API 调用
 * 
 * 所有请求自动携带 Supabase JWT Token（Authorization: Bearer）
 */

import { supabase } from './supabase';

// 后端 API 基础 URL
export const API_BASE = (import.meta as any).env.VITE_API_BASE_URL || 'http://localhost:3001';

// UUID 格式验证（防止本地 folderId 如 'welcome' 被发送到后端）
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function isValidUUID(id: string | undefined | null): boolean {
    return !!id && UUID_REGEX.test(id);
}

/**
 * 获取当前用户的 Supabase JWT access_token
 * 用于后端 API 鉴权（middleware 校验）
 */
export async function getAuthToken(): Promise<string | null> {
    try {
        const { data: { session } } = await supabase.auth.getSession();
        return session?.access_token ?? null;
    } catch {
        return null;
    }
}

// 通用请求封装（自动携带 JWT Token）
async function apiRequest<T>(
    path: string,
    options: RequestInit = {}
): Promise<T> {
    const url = `${API_BASE}${path}`;

    // 自动获取 JWT Token 并携带到请求头
    const token = await getAuthToken();
    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(options.headers as Record<string, string> || {}),
    };
    if (token) {
        headers['Authorization'] = `Bearer ${token}`;
    }

    const response = await fetch(url, {
        ...options,
        headers,
    });

    const responseData = await response.json().catch(() => ({}));

    if (!response.ok) {
        // 抛出包含完整错误信息的错误对象
        const error = new Error(responseData.error || responseData.message || `API 请求失败: ${response.status}`);
        (error as any).code = responseData.code;
        (error as any).data = responseData.data;
        (error as any).status = response.status;
        throw error;
    }

    return responseData;
}

// ============================================
// 论文相关 API
// ============================================

/**
 * 项目类型定义
 */
export interface Project {
    id: string;
    user_id: string;
    title: string;
    subtitle?: string;
    color: string;
    created_at: string;
    updated_at: string;
}

/**
 * 获取用户项目列表
 */
export async function fetchProjects(userId: string): Promise<{ projects: Project[] }> {
    return apiRequest(`/api/projects?userId=${userId}`);
}

/**
 * 创建新项目
 */
export async function createProject(data: {
    userId: string;
    title: string;
    subtitle?: string;
    color?: string
}): Promise<{ project: Project }> {
    return apiRequest('/api/projects', {
        method: 'POST',
        body: JSON.stringify(data)
    });
}

/**
 * 更新项目信息
 */
export async function updateProject(
    projectId: string,
    data: Partial<Pick<Project, 'title' | 'subtitle' | 'color'>>
): Promise<{ project: Project }> {
    return apiRequest(`/api/projects/${projectId}`, {
        method: 'PATCH',
        body: JSON.stringify(data)
    });
}

/**
 * 删除项目
 */
export async function deleteProject(projectId: string, userId?: string): Promise<{ success: boolean }> {
    const qs = userId ? `?userId=${userId}` : '';
    return apiRequest(`/api/projects/${projectId}${qs}`, {
        method: 'DELETE'
    });
}

/**
 * 论文类型定义（与后端一致）
 */

export interface PaperRecord {
    id: string;
    project_id: string | null;
    user_id: string;
    file_url: string;
    file_size?: number;  // 原文PDF文件大小（字节）
    filename: string;
    title: string | null;
    full_text: string | null;
    status: 'uploading' | 'processing' | 'ready' | 'failed';
    authors: string | null;
    year: number | null;
    progress: number;
    deleted_at: string | null;
    created_at: string;
    updated_at: string;
    parse_status?: 'unparsed' | 'parsing' | 'parsed' | 'failed' | 'low_quality';
    parse_progress?: number;
}

/**
 * 获取论文列表
 */
export async function fetchPapers(params: {
    userId: string;
    projectId?: string;
    status?: string;
    includeDeleted?: boolean;
}): Promise<{ papers: PaperRecord[] }> {
    const searchParams = new URLSearchParams();
    searchParams.set('userId', params.userId);
    if (params.projectId) searchParams.set('projectId', params.projectId);
    if (params.status) searchParams.set('status', params.status);
    if (params.includeDeleted) searchParams.set('includeDeleted', 'true');

    return apiRequest(`/api/papers?${searchParams.toString()}`);
}

/**
 * 获取单篇论文详情
 */
export async function fetchPaper(
    paperId: string,
    options?: { includeMetadata?: boolean }
): Promise<{ paper: PaperRecord; metadata?: any[]; figures?: any[] }> {
    const searchParams = new URLSearchParams();
    if (options?.includeMetadata) searchParams.set('includeMetadata', 'true');
    const qs = searchParams.toString();
    return apiRequest(`/api/papers/${paperId}${qs ? `?${qs}` : ''}`);
}

/**
 * 更新论文信息
 */
export async function updatePaper(
    paperId: string,
    data: Partial<Pick<PaperRecord, 'title' | 'authors' | 'year' | 'status' | 'progress' | 'project_id' | 'deleted_at'>>
): Promise<{ paper: PaperRecord }> {
    return apiRequest(`/api/papers/${paperId}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
    });
}

/**
 * 删除论文
 */
export async function deletePaper(
    paperId: string,
    permanent: boolean = false
): Promise<{ success: boolean; message: string }> {
    const qs = permanent ? '?permanent=true' : '';
    return apiRequest(`/api/papers/${paperId}${qs}`, {
        method: 'DELETE',
    });
}

/**
 * 恢复已删除的论文（清除 deleted_at）
 */
export async function restorePaper(paperId: string): Promise<{ paper: PaperRecord }> {
    return updatePaper(paperId, { deleted_at: null as any });
}

// ============================================
// 文件上传相关 API
// ============================================

/**
 * 获取预签名上传 URL
 */
export async function getUploadSignedUrl(params: {
    filename: string;
    contentType: string;
    userId: string;
    projectId?: string;
}): Promise<{ uploadUrl: string; publicUrl: string; fileId: string }> {
    return apiRequest('/api/upload/sign', {
        method: 'POST',
        body: JSON.stringify(params),
    });
}

/**
 * 上传文件到 R2（使用预签名 URL 直传）
 */
export async function uploadFileToR2(
    uploadUrl: string,
    file: File
): Promise<void> {
    const response = await fetch(uploadUrl, {
        method: 'PUT',
        body: file,
        headers: {
            'Content-Type': file.type,
        },
    });

    if (!response.ok) {
        throw new Error(`文件上传失败: ${response.status}`);
    }
}

/**
 * 触发 PDF 解析（通知 Python 服务）
 */
export async function triggerPdfParsing(params: {
    fileUrl: string;
    paperId: string;
}): Promise<void> {
    const pythonServiceUrl = (import.meta as any).env.VITE_PYTHON_SERVICE_URL || 'http://localhost:8000';

    const response = await fetch(`${pythonServiceUrl}/parse_pdf`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            file_url: params.fileUrl,
            paper_id: params.paperId,
        }),
    });

    if (!response.ok) {
        console.error('触发 PDF 解析失败');
    }
}

/**
 * 完整的论文上传流程（服务端代理上传）
 * 1. 通过 FormData 将文件上传到后端
 * 2. 后端代理上传到 R2 + 创建 DB 记录
 * 3. 更新论文信息（标题、作者等）
 * 4. 触发 Python 服务解析 PDF
 */
export async function uploadPaper(params: {
    file: File;
    userId: string;
    title?: string;
    authors?: string;
    projectId?: string;
    onProgress?: (stage: string) => void;
}): Promise<PaperRecord> {
    const { file, userId, title, authors, projectId, onProgress } = params;

    // 步骤 1: 通过后端代理上传文件到 R2
    onProgress?.('正在上传文件...');
    const formData = new FormData();
    formData.append('file', file);
    formData.append('userId', userId);
    if (projectId && isValidUUID(projectId)) {
        formData.append('projectId', projectId);
    }

    // 获取 JWT Token 用于鉴权
    const token = await getAuthToken();
    const uploadHeaders: Record<string, string> = {};
    if (token) {
        uploadHeaders['Authorization'] = `Bearer ${token}`;
    }

    const uploadRes = await fetch(`${API_BASE}/api/upload/file`, {
        method: 'POST',
        body: formData,
        headers: uploadHeaders,
        // 注意：FormData 不设置 Content-Type，让浏览器自动添加 boundary
    });

    if (!uploadRes.ok) {
        const errData = await uploadRes.json().catch(() => ({}));
        throw new Error(errData.error || `上传失败: ${uploadRes.status}`);
    }

    const { paper: createdPaper, publicUrl, fileId } = await uploadRes.json();

    // 步骤 2: 更新论文信息（标题、作者等）+ 状态改为 processing
    onProgress?.('正在处理论文...');
    const updateData: Record<string, any> = { status: 'processing' };
    if (title) updateData.title = title;
    if (authors) updateData.authors = authors;

    const { paper } = await updatePaper(fileId, updateData);

    // 步骤 3: 触发 Python 服务解析 PDF
    onProgress?.('正在解析 PDF 内容...');
    await triggerPdfParsing({
        fileUrl: publicUrl,
        paperId: fileId,
    }).catch(err => {
        // PDF 解析失败不应阻断主流程
        console.warn('触发 PDF 解析服务失败（可能未启动）:', err);
    });

    return paper;
}


// ============================================
// 元数据相关 API（逐层披露机制）
// ============================================

/**
 * 获取论文结构化元数据
 */
export async function fetchPaperMetadata(
    paperId: string,
    options?: {
        sections?: string[];   // 筛选特定章节
        summaryOnly?: boolean; // 仅返回摘要，不返回全文
    }
): Promise<{ metadata: any[]; figures: any[]; totalSections: number; totalFigures: number }> {
    const searchParams = new URLSearchParams();
    if (options?.sections) searchParams.set('sections', options.sections.join(','));
    if (options?.summaryOnly) searchParams.set('summaryOnly', 'true');
    const qs = searchParams.toString();
    return apiRequest(`/api/papers/${paperId}/metadata${qs ? `?${qs}` : ''}`);
}

// ============================================
// 翻译相关 API (v3 — PDFMathTranslate Integration)
// ============================================

/**
 * 翻译状态类型
 */
export type TranslationStatus =
    | 'not_found'
    | 'queued'
    | 'downloading'
    | 'translating'
    | 'uploading'
    | 'completed'
    | 'failed'
    | 'cancelled';

/**
 * 翻译模式
 */
export type TranslationMode = 'mono' | 'dual';

/**
 * 翻译进度
 */
export interface TranslationProgress {
    percent: number;
    current_page: number;
    total_pages: number;
}

/**
 * 翻译结果 (GET /api/papers/[id]/translate)
 */
export interface TranslationResult {
    paper_id: string;
    status: TranslationStatus;
    translation_mode?: TranslationMode;
    progress?: TranslationProgress;
    translated_pdf_url?: string | null;
    immersive_pdf_url?: string;       // 向后兼容
    error_message?: string | null;
    translate_engine?: string;
    retry_count?: number;
    started_at?: string | null;
    completed_at?: string | null;
    // 向后兼容旧字段
    total_paragraphs?: number;
    translated_count?: number;
    message?: string;
    success?: boolean;
    task_id?: string;
}

/**
 * 触发论文翻译
 * @param mode  'mono' = 翻译为中文（默认）| 'dual' = 双语对照（已废弃，前端仅用 mono）
 */
export async function translatePaper(
    paperId: string,
    mode: TranslationMode = 'mono'
): Promise<TranslationResult> {
    return apiRequest(`/api/papers/${paperId}/translate`, {
        method: 'POST',
        body: JSON.stringify({ mode }),
    });
}

/**
 * 查询翻译状态和结果
 */
export async function getTranslationStatus(
    paperId: string
): Promise<TranslationResult> {
    return apiRequest(`/api/papers/${paperId}/translate`);
}

/**
 * 取消正在进行的翻译任务
 */
export async function cancelTranslation(
    paperId: string
): Promise<{ success: boolean; message: string }> {
    return apiRequest(`/api/papers/${paperId}/translate/cancel`, {
        method: 'POST',
    });
}

// ============================================
// 高亮标注相关 API
// ============================================

export interface Highlight {
    id: string;
    paper_id: string;
    user_id: string;
    position_data: any; // JSON
    content: string;
    annotation?: string;
    color: string;
    source?: 'original' | 'translated';
    created_at: string;
}

export async function fetchHighlights(params: {
    paperId: string;
    userId: string;
    source?: 'original' | 'translated';
}): Promise<{ highlights: Highlight[] }> {
    const qs = new URLSearchParams({ paperId: params.paperId, userId: params.userId });
    if (params.source) qs.set('source', params.source);
    return apiRequest(`/api/highlights?${qs.toString()}`);
}

export async function createHighlight(data: {
    userId: string;
    paperId: string;
    content: string;
    positionData: any;
    color?: string;
    annotation?: string;
    source?: 'original' | 'translated';
}): Promise<{ highlight: Highlight }> {
    return apiRequest('/api/highlights', {
        method: 'POST',
        body: JSON.stringify(data)
    });
}

export async function deleteHighlight(id: string, userId?: string): Promise<{ success: boolean }> {
    const qs = userId ? `?userId=${userId}` : '';
    return apiRequest(`/api/highlights/${id}${qs}`, { method: 'DELETE' });
}

// ============================================
// 笔记相关 API
// ============================================

export interface Note {
    id: string;
    paper_id: string;
    user_id: string;
    content: string;
    format: string;
    created_at: string;
    updated_at: string;
}

export async function fetchNotes(params: { paperId: string; userId: string }): Promise<{ notes: Note[] }> {
    return apiRequest(`/api/notes?paperId=${params.paperId}&userId=${params.userId}`);
}

export async function createNote(data: {
    userId: string;
    paperId: string;
    content: string;
    format?: string;
}): Promise<{ note: Note }> {
    return apiRequest('/api/notes', {
        method: 'POST',
        body: JSON.stringify(data)
    });
}

export async function updateNote(id: string, content: string, userId?: string): Promise<{ note: Note }> {
    return apiRequest(`/api/notes/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ content, userId })
    });
}

export async function deleteNote(id: string, userId?: string): Promise<{ success: boolean }> {
    const qs = userId ? `?userId=${userId}` : '';
    return apiRequest(`/api/notes/${id}${qs}`, { method: 'DELETE' });
}

// ============================================
// 通知（站内信）相关 API
// ============================================

/**
 * 通知类型定义
 */
export interface Notification {
    id: string;
    user_id: string;
    title: string;
    content: string;
    type: 'system' | 'update' | 'welcome';
    is_read: boolean;
    created_at: string;
}

/**
 * 获取通知列表
 */
export async function fetchNotifications(): Promise<{ notifications: Notification[] }> {
    return apiRequest('/api/notifications');
}

/**
 * 标记单条通知已读
 */
export async function markNotificationRead(id: string): Promise<{ success: boolean }> {
    return apiRequest(`/api/notifications/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_read: true }),
    });
}

/**
 * 全部标记已读
 */
export async function markAllNotificationsRead(): Promise<{ success: boolean }> {
    return apiRequest('/api/notifications', {
        method: 'PATCH',
        body: JSON.stringify({ action: 'read-all' }),
    });
}

// ============================================
// 用户 Profile 相关 API
// ============================================

/**
 * 用户 Profile 类型定义
 */
export interface UserProfileData {
    id: string;
    display_name: string | null;
    avatar_url: string | null;
    email: string;
    created_at: string;
    updated_at: string;
}

/**
 * 获取当前用户 Profile
 */
export async function fetchProfile(): Promise<{ profile: UserProfileData }> {
    return apiRequest('/api/profile');
}

/**
 * 更新用户 Profile
 */
export async function updateProfile(data: { display_name: string }): Promise<{ profile: UserProfileData }> {
    return apiRequest('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify(data),
    });
}

/**
 * 上传用户头像
 * 使用 FormData 上传（不设置 Content-Type，让浏览器自动添加 boundary）
 */
export async function uploadAvatar(file: File): Promise<{ avatar_url: string }> {
    const formData = new FormData();
    formData.append('file', file);

    const url = `${API_BASE}/api/profile/avatar`;
    const token = await getAuthToken();
    const headers: Record<string, string> = {};
    if (token) {
        headers['Authorization'] = `Bearer ${token}`;
    }

    const response = await fetch(url, {
        method: 'POST',
        body: formData,
        headers,
    });

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || `头像上传失败: ${response.status}`);
    }

    return response.json();
}

// ============================================
// 用户额度(Quota)相关 API
// ============================================

/**
 * 用户额度用量响应类型
 */
export interface QuotaUsageResponse {
    storage: {
        used: number;
        usedFormatted: string;
        total: number;
        totalFormatted: string;
        remaining: string;
        percentage: number;
        isUnlimited: boolean;
    };
    translate: {
        papersUsed: number;
        papersTotal: number;
        papersRemaining: string;
        pagesUsed: number;
        pagesTotal: number;
        pagesRemaining: string;
        percentage: number;
        isUnlimited: boolean;
    };
    chat: {
        tokensUsed: number;
        tokensUsedFormatted: string;
        tokensTotal: number;
        tokensTotalFormatted: string;
        tokensRemaining: string;
        percentage: number;
        isUnlimited: boolean;
        estimatedChats: string;
        estimatedChatsRemaining: string;
    };
    cost: {
        total: number;
        ceil: number;
        isOverCeil: boolean;
        isAlert: boolean;
        isUnlimited: boolean;
    };
    tier: {
        code: string;
        name: string;
    };
}

/**
 * 获取当前用户额度使用量
 * 用于订阅管理界面展示存储空间、翻译页数、AI Tokens使用量
 */
export async function fetchQuotaUsage(): Promise<{ success: boolean; data: QuotaUsageResponse }> {
    return apiRequest('/api/user/quota/usage');
}

// ============================================
// AI 阅读助手 ETL 相关 API
// ============================================

/**
 * 触发 ETL 论文深度解析（新增）
 */
export async function triggerEtlParsing(params: {
    paperId: string;
    userId: string;
}): Promise<{ task_id: string; status: string }> {
    const pythonServiceUrl = (import.meta as any).env.VITE_PYTHON_SERVICE_URL || 'http://localhost:8000';
    const internalSecret = (import.meta as any).env.VITE_PYTHON_API_SECRET || '';
    const response = await fetch(`${pythonServiceUrl}/api/etl/trigger`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-Internal-Secret': internalSecret,
        },
        body: JSON.stringify({
            paper_id: params.paperId,
            user_id: params.userId,
        }),
    });
    if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.detail || '触发 ETL 解析失败');
    }
    return response.json();
}

/**
 * 获取 ETL 解析状态（新增）
 */
export async function getEtlStatus(taskId: string): Promise<{ status: string; progress: number; error_msg?: string }> {
    const pythonServiceUrl = (import.meta as any).env.VITE_PYTHON_SERVICE_URL || 'http://localhost:8000';
    const internalSecret = (import.meta as any).env.VITE_PYTHON_API_SECRET || '';
    const response = await fetch(`${pythonServiceUrl}/api/etl/status/${taskId}`, {
        headers: {
            'X-Internal-Secret': internalSecret,
        },
    });
    if (!response.ok) {
        throw new Error('获取 ETL 状态失败');
    }
    return response.json();
}


// ============================================
// 用户反馈相关 API
// ============================================

/**
 * 反馈类型定义
 */
export type FeedbackType = 'bug_report' | 'feature_request' | 'experience' | 'other';

/**
 * 用户反馈数据结构
 */
export interface UserFeedback {
    id: string;
    feedback_type: FeedbackType;
    title: string;
    description: string;
    images: string[];
    status: 'pending' | 'reviewed' | 'resolved' | 'rejected';
    admin_notes?: string;
    created_at: string;
    updated_at: string;
}

/**
 * 提交用户反馈
 * @param params 反馈参数
 * @returns 提交结果
 */
export async function submitFeedback(params: {
    feedbackType: FeedbackType;
    title: string;
    description: string;
    images: File[];
}): Promise<{ success: boolean; feedback: UserFeedback; message: string }> {
    const formData = new FormData();
    formData.append('feedback_type', params.feedbackType);
    formData.append('title', params.title);
    formData.append('description', params.description);
    
    // 添加图片
    for (const image of params.images) {
        formData.append('images', image);
    }

    // 获取 JWT Token 用于鉴权
    const token = await getAuthToken();
    const headers: Record<string, string> = {};
    if (token) {
        headers['Authorization'] = `Bearer ${token}`;
    }

    const response = await fetch(`${API_BASE}/api/feedback`, {
        method: 'POST',
        body: formData,
        headers,
    });

    if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || '提交反馈失败');
    }

    return response.json();
}

/**
 * 获取当前用户的反馈列表
 * @returns 反馈列表
 */
export async function getUserFeedback(): Promise<{ feedback: UserFeedback[] }> {
    const token = await getAuthToken();
    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
    };
    if (token) {
        headers['Authorization'] = `Bearer ${token}`;
    }

    const response = await fetch(`${API_BASE}/api/feedback`, {
        method: 'GET',
        headers,
    });

    if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || '获取反馈列表失败');
    }

    return response.json();
}

