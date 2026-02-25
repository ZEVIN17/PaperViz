/**
 * 用户反馈 API
 * POST /api/feedback — 提交用户反馈
 * GET  /api/feedback — 获取当前用户的反馈列表
 */

import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdmin } from '@/lib/supabase';
import { getUserId } from '@/lib/auth';
import { createR2Client, deleteFile } from '@/lib/r2';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import { randomUUID } from 'crypto';
import { rateLimit } from '@/lib/redis-cache';
import { fileTypeFromBuffer } from 'file-type';
import xss from 'xss';

// 允许的图片类型（基于 Magic Number 检测）
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const ALLOWED_EXTENSIONS = ['jpg', 'jpeg', 'png', 'gif', 'webp'];
const MAX_IMAGES = 5;
const MAX_IMAGE_SIZE = 5 * 1024 * 1024; // 5MB

// 速率限制配置
const RATE_LIMIT_WINDOW = 60; // 1分钟
const RATE_LIMIT_MAX = 1; // 1分钟最多1次
const RATE_LIMIT_DAILY_WINDOW = 86400; // 24小时
const RATE_LIMIT_DAILY_MAX = 5; // 每天最多5次

export async function GET(request: NextRequest) {
    const [userId, authError] = getUserId(request);
    if (authError) return authError;

    const supabase = createSupabaseAdmin();

    const { data: feedback, error } = await supabase
        .from('user_feedback')
        .select('id, feedback_type, title, description, images, status, admin_notes, created_at, updated_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });

    if (error) {
        console.error('获取反馈列表失败:', error);
        return NextResponse.json({ error: '获取反馈列表失败' }, { status: 500 });
    }

    return NextResponse.json({ feedback: feedback || [] });
}

export async function POST(request: NextRequest) {
    const [userId, authError] = getUserId(request);
    if (authError) return authError;

    // 获取客户端 IP 用于限流
    const clientIP = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() 
        || request.headers.get('x-real-ip') 
        || 'unknown';

    // 速率限制检查：1分钟限制
    const minuteKey = `feedback:minute:${userId}:${clientIP}`;
    if (!await rateLimit(minuteKey, RATE_LIMIT_MAX, RATE_LIMIT_WINDOW)) {
        return NextResponse.json(
            { error: '提交过于频繁，请1分钟后再试' },
            { status: 429 }
        );
    }

    // 速率限制检查：每日限制
    const dailyKey = `feedback:daily:${userId}:${clientIP}`;
    if (!await rateLimit(dailyKey, RATE_LIMIT_DAILY_MAX, RATE_LIMIT_DAILY_WINDOW)) {
        return NextResponse.json(
            { error: '今日反馈次数已达上限（5次），请明天再提交' },
            { status: 429 }
        );
    }

    // 用于跟踪已上传的文件，以便在失败时回滚
    const uploadedFileKeys: string[] = [];

    try {
        const formData = await request.formData();
        
        const feedbackType = formData.get('feedback_type') as string;
        const title = formData.get('title') as string;
        const description = formData.get('description') as string;
        const images = formData.getAll('images') as File[];

        // 验证必填字段
        if (!feedbackType || !title || !description) {
            return NextResponse.json(
                { error: '缺少必填字段：反馈类型、标题和描述' },
                { status: 400 }
            );
        }

        // 验证反馈类型
        const validTypes = ['bug_report', 'feature_request', 'experience', 'other'];
        if (!validTypes.includes(feedbackType)) {
            return NextResponse.json(
                { error: '无效的反馈类型' },
                { status: 400 }
            );
        }

        // XSS 防护：对标题和描述进行 HTML 转义
        const safeTitle = xss(title.trim(), { whiteList: {} });
        const safeDescription = xss(description.trim(), { whiteList: {} });

        // 验证图片数量
        if (images.length > MAX_IMAGES) {
            return NextResponse.json(
                { error: `最多只能上传 ${MAX_IMAGES} 张图片` },
                { status: 400 }
            );
        }

        // 处理图片上传
        const uploadedImages: string[] = [];
        const r2Client = createR2Client();
        const bucketName = process.env.R2_BUCKET_NAME;
        const publicUrlBase = process.env.R2_PUBLIC_URL;

        for (const image of images) {
            // 读取文件内容用于 Magic Number 检测
            const imageBuffer = Buffer.from(await image.arrayBuffer());
            
            // 检测真实文件类型（Magic Number）
            const fileTypeResult = await fileTypeFromBuffer(imageBuffer);
            const detectedMimeType = fileTypeResult?.mime || '';
            const detectedExt = fileTypeResult?.ext || '';

            // 验证真实文件类型
            if (!ALLOWED_MIME_TYPES.includes(detectedMimeType) || !ALLOWED_EXTENSIONS.includes(detectedExt)) {
                return NextResponse.json(
                    { error: `不支持的图片格式，仅支持 JPEG、PNG、GIF、WebP` },
                    { status: 400 }
                );
            }

            // 验证图片大小
            if (image.size > MAX_IMAGE_SIZE) {
                return NextResponse.json(
                    { error: `图片大小超过限制（最大 5MB）: ${image.name}` },
                    { status: 400 }
                );
            }

            // 生成唯一文件名（使用检测到的真实扩展名）
            const fileName = `feedback/${userId}/${randomUUID()}.${detectedExt}`;

            // 上传到 R2
            await r2Client.send(new PutObjectCommand({
                Bucket: bucketName,
                Key: fileName,
                Body: imageBuffer,
                ContentType: detectedMimeType,
            }));

            // 记录已上传的文件路径，用于回滚
            uploadedFileKeys.push(fileName);

            // 构建公共访问 URL
            const imageUrl = publicUrlBase
                ? `${publicUrlBase}/${fileName}`
                : `https://${bucketName}.${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${fileName}`;

            uploadedImages.push(imageUrl);
        }

        // 保存反馈到数据库
        const supabase = createSupabaseAdmin();
        const { data: feedback, error } = await supabase
            .from('user_feedback')
            .insert({
                user_id: userId,
                feedback_type: feedbackType,
                title: safeTitle,
                description: safeDescription,
                images: uploadedImages,
                status: 'pending',
            })
            .select('id, feedback_type, title, description, images, status, created_at')
            .single();

        if (error) {
            console.error('保存反馈失败:', error);
            
            // 回滚：删除已上传的图片
            for (const fileKey of uploadedFileKeys) {
                try {
                    await deleteFile(fileKey);
                    console.log(`回滚删除成功: ${fileKey}`);
                } catch (deleteError) {
                    console.error(`回滚删除失败: ${fileKey}`, deleteError);
                }
            }
            
            return NextResponse.json(
                { error: '提交反馈失败，请稍后重试' },
                { status: 500 }
            );
        }

        return NextResponse.json({
            success: true,
            feedback,
            message: '反馈提交成功，感谢您的宝贵意见！'
        });
    } catch (error) {
        console.error('处理反馈失败:', error);
        
        // 发生异常时回滚已上传的图片
        for (const fileKey of uploadedFileKeys) {
            try {
                await deleteFile(fileKey);
                console.log(`异常回滚删除成功: ${fileKey}`);
            } catch (deleteError) {
                console.error(`异常回滚删除失败: ${fileKey}`, deleteError);
            }
        }
        
        return NextResponse.json(
            { error: '提交反馈失败，请稍后重试' },
            { status: 500 }
        );
    }
}

export const dynamic = 'force-dynamic';
export const maxDuration = 60;
