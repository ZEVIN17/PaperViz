/**
 * 文件上传预签名 URL 生成 API
 * POST /api/upload/sign
 * 
 * 功能：
 * 1. 为 Cloudflare R2 生成预签名 URL
 * 2. 在 papers 表创建 status='uploading' 的记录
 * 3. 返回上传 URL 和公共访问 URL
 */

import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdmin } from '@/lib/supabase';
import { generatePresignedUploadUrl, generateFileKey } from '@/lib/r2';
import { getUserId } from '@/lib/auth';

// 请求体类型定义
interface SignUploadRequest {
    filename: string;
    contentType: string;
    userId: string;
    projectId?: string;
}

// 响应体类型定义
interface SignUploadResponse {
    uploadUrl: string;
    publicUrl: string;
    fileId: string;
}

export async function POST(request: NextRequest) {
    try {
        // 从 JWT 获取真实用户 ID（不信任前端传入的 userId）
        const [userId, authError] = getUserId(request);
        if (authError) return authError;

        // 解析请求体
        const body: SignUploadRequest = await request.json();

        // 参数验证
        if (!body.filename || !body.contentType) {
            return NextResponse.json(
                { error: '缺少必要参数: filename, contentType' },
                { status: 400 }
            );
        }

        // 验证文件类型（仅允许 PDF）
        if (body.contentType !== 'application/pdf') {
            return NextResponse.json(
                { error: '仅支持 PDF 文件格式' },
                { status: 400 }
            );
        }

        // 生成文件存储路径（使用 JWT 中的 userId）
        const fileKey = generateFileKey(userId, body.filename);

        // 生成预签名上传 URL
        const { uploadUrl, publicUrl } = await generatePresignedUploadUrl(
            fileKey,
            body.contentType
        );

        // 在数据库中创建论文记录
        const supabase = createSupabaseAdmin();

        // 验证 projectId 是否为合法 UUID（防止前端传入本地 folder ID 如 'welcome'）
        const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        const validProjectId = body.projectId && UUID_REGEX.test(body.projectId) ? body.projectId : null;

        const { data: paper, error: dbError } = await supabase
            .from('papers')
            .insert({
                user_id: userId,
                project_id: validProjectId,
                file_url: publicUrl,
                filename: body.filename,
                status: 'uploading',
            })
            .select('id')
            .single();

        if (dbError) {
            console.error('数据库错误:', dbError);
            return NextResponse.json(
                { error: '创建论文记录失败' },
                { status: 500 }
            );
        }

        // 返回响应
        const response: SignUploadResponse = {
            uploadUrl,
            publicUrl,
            fileId: paper.id,
        };

        return NextResponse.json(response);

    } catch (error) {
        console.error('生成预签名 URL 失败:', error);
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
