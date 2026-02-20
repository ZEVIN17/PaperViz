/**
 * 文件上传代理 API
 * POST /api/upload/file
 *
 * 功能：
 * 1. 接收前端上传的 PDF 文件（FormData）
 * 2. 服务端生成预签名 URL 并上传到 R2
 * 3. 在 papers 表创建记录
 * 4. 返回论文信息
 *
 * 解决浏览器直连 R2 端点因网络/CORS 限制导致 "Load failed" 的问题
 */

import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdmin } from '@/lib/supabase';
import { createR2Client, generateFileKey, deleteFile } from '@/lib/r2';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import { getUserId } from '@/lib/auth';

// 最大文件大小：50MB
const MAX_FILE_SIZE = 50 * 1024 * 1024;

export async function POST(request: NextRequest) {
    try {
        // 从 JWT 获取真实用户 ID（不信任前端传入的 userId）
        const [userId, authError] = getUserId(request);
        if (authError) return authError;

        // 解析 FormData
        const formData = await request.formData();
        const file = formData.get('file') as File | null;
        const projectId = formData.get('projectId') as string | null;

        // 参数验证
        if (!file) {
            return NextResponse.json(
                { error: '缺少必要参数: file' },
                { status: 400 }
            );
        }

        // 验证文件类型
        if (file.type !== 'application/pdf') {
            return NextResponse.json(
                { error: '仅支持 PDF 文件格式' },
                { status: 400 }
            );
        }

        // 验证文件大小
        if (file.size > MAX_FILE_SIZE) {
            return NextResponse.json(
                { error: `文件大小超过限制（最大 ${MAX_FILE_SIZE / 1024 / 1024}MB）` },
                { status: 400 }
            );
        }

        // 生成文件存储路径
        const fileKey = generateFileKey(userId, file.name);

        // 读取文件内容为 Buffer
        const fileBuffer = Buffer.from(await file.arrayBuffer());

        // 服务端上传到 R2
        const r2Client = createR2Client();
        const bucketName = process.env.R2_BUCKET_NAME;
        const publicUrlBase = process.env.R2_PUBLIC_URL;

        await r2Client.send(new PutObjectCommand({
            Bucket: bucketName,
            Key: fileKey,
            Body: fileBuffer,
            ContentType: 'application/pdf',
        }));

        // 构建公共访问 URL
        const publicUrl = publicUrlBase
            ? `${publicUrlBase}/${fileKey}`
            : `https://${bucketName}.${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${fileKey}`;

        // 验证 projectId 是否为合法 UUID
        const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        const validProjectId = projectId && UUID_REGEX.test(projectId) ? projectId : null;

        // 在数据库中创建论文记录
        const supabase = createSupabaseAdmin();
        const { data: paper, error: dbError } = await supabase
            .from('papers')
            .insert({
                user_id: userId,
                project_id: validProjectId,
                file_url: publicUrl,
                filename: file.name,
                status: 'uploading',
            })
            .select('*')
            .single();

        if (dbError) {
            console.error('数据库错误:', dbError);
            // 回滚：删除已上传到 R2 的文件，避免孤儿文件
            try {
                await deleteFile(fileKey);
                console.log('回滚：已删除 R2 文件', fileKey);
            } catch (rollbackErr) {
                console.error('回滚删除 R2 文件失败:', rollbackErr);
            }
            return NextResponse.json(
                { error: '创建论文记录失败' },
                { status: 500 }
            );
        }

        return NextResponse.json({
            paper,
            publicUrl,
            fileId: paper.id,
        });

    } catch (error) {
        console.error('代理上传失败:', error);
        return NextResponse.json(
            { error: '文件上传失败，请稍后重试' },
            { status: 500 }
        );
    }
}

// Next.js App Router：配置动态渲染和最大请求体
export const dynamic = 'force-dynamic';
export const maxDuration = 60; // 最大 60 秒超时
