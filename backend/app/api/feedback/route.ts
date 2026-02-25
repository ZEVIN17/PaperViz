/**
 * 用户反馈 API
 * POST /api/feedback — 提交用户反馈
 * GET  /api/feedback — 获取当前用户的反馈列表
 */

import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdmin } from '@/lib/supabase';
import { getUserId } from '@/lib/auth';
import { createR2Client } from '@/lib/r2';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import { randomUUID } from 'crypto';

// 允许的图片类型
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const MAX_IMAGES = 5;
const MAX_IMAGE_SIZE = 5 * 1024 * 1024; // 5MB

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
            // 验证图片类型
            if (!ALLOWED_IMAGE_TYPES.includes(image.type)) {
                return NextResponse.json(
                    { error: `不支持的图片类型: ${image.type}，仅支持 JPEG、PNG、GIF、WebP` },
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

            // 生成唯一文件名
            const ext = image.name.split('.').pop() || 'jpg';
            const fileName = `feedback/${userId}/${randomUUID()}.${ext}`;
            const imageBuffer = Buffer.from(await image.arrayBuffer());

            // 上传到 R2
            await r2Client.send(new PutObjectCommand({
                Bucket: bucketName,
                Key: fileName,
                Body: imageBuffer,
                ContentType: image.type,
            }));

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
                title: title.trim(),
                description: description.trim(),
                images: uploadedImages,
                status: 'pending',
            })
            .select('id, feedback_type, title, description, images, status, created_at')
            .single();

        if (error) {
            console.error('保存反馈失败:', error);
            // 注意：这里不删除已上传的图片，因为它们已经存储了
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
        return NextResponse.json(
            { error: '提交反馈失败，请稍后重试' },
            { status: 500 }
        );
    }
}

export const dynamic = 'force-dynamic';
export const maxDuration = 60;
