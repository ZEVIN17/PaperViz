/**
 * 头像上传 API
 * POST /api/profile/avatar — 上传用户头像到 R2
 *
 * 流程：
 * 1. 接收 FormData（file 字段）
 * 2. 上传到 R2（avatars/{userId}/{timestamp}_{filename}）
 * 3. 删除旧头像文件（如果有）
 * 4. 更新 profiles.avatar_url
 */

import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdmin } from '@/lib/supabase';
import { createR2Client, deleteFile } from '@/lib/r2';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import { getUserId } from '@/lib/auth';

// 最大头像大小：5MB
const MAX_AVATAR_SIZE = 5 * 1024 * 1024;
// 允许的图片类型
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

/**
 * 从完整的 avatar_url 中提取 R2 object key
 * 例如：https://xxx.r2.cloudflarestorage.com/avatars/userId/123_file.jpg → avatars/userId/123_file.jpg
 */
function extractR2Key(avatarUrl: string): string | null {
    if (!avatarUrl) return null;
    // 匹配 avatars/ 开头的路径
    const match = avatarUrl.match(/(avatars\/[^?#]+)/);
    return match ? match[1] : null;
}

export async function POST(request: NextRequest) {
    try {
        const [userId, authError] = getUserId(request);
        if (authError) return authError;

        // 解析 FormData
        const formData = await request.formData();
        const file = formData.get('file') as File | null;

        if (!file) {
            return NextResponse.json({ error: '缺少文件' }, { status: 400 });
        }

        // 验证文件类型
        if (!ALLOWED_TYPES.includes(file.type)) {
            return NextResponse.json(
                { error: '仅支持 JPEG、PNG、WebP、GIF 格式的图片' },
                { status: 400 }
            );
        }

        // 验证文件大小
        if (file.size > MAX_AVATAR_SIZE) {
            return NextResponse.json(
                { error: `头像大小不能超过 ${MAX_AVATAR_SIZE / 1024 / 1024}MB` },
                { status: 400 }
            );
        }

        // 生成文件存储路径
        const ext = file.name.split('.').pop() || 'jpg';
        const sanitizedName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const fileKey = `avatars/${userId}/${Date.now()}_${sanitizedName}`;

        // 读取文件内容
        const fileBuffer = Buffer.from(await file.arrayBuffer());

        // 上传到 R2
        const r2Client = createR2Client();
        const bucketName = process.env.R2_BUCKET_NAME;
        const publicUrlBase = process.env.R2_PUBLIC_URL;

        await r2Client.send(new PutObjectCommand({
            Bucket: bucketName,
            Key: fileKey,
            Body: fileBuffer,
            ContentType: file.type,
        }));

        // 构建公共访问 URL
        const avatarUrl = publicUrlBase
            ? `${publicUrlBase}/${fileKey}`
            : `https://${bucketName}.${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${fileKey}`;

        // 获取旧头像 URL 并删除旧文件
        const supabase = createSupabaseAdmin();
        const { data: oldProfile } = await supabase
            .from('profiles')
            .select('avatar_url')
            .eq('id', userId)
            .single();

        if (oldProfile?.avatar_url) {
            const oldKey = extractR2Key(oldProfile.avatar_url);
            if (oldKey) {
                try {
                    await deleteFile(oldKey);
                    console.log('已删除旧头像:', oldKey);
                } catch (err) {
                    // 旧头像删除失败不阻断流程
                    console.warn('删除旧头像失败（非致命）:', err);
                }
            }
        }

        // 更新 profiles 表
        const { error: updateError } = await supabase
            .from('profiles')
            .update({ avatar_url: avatarUrl })
            .eq('id', userId);

        if (updateError) {
            console.error('更新头像 URL 失败:', updateError);
            // 尝试回滚：删除已上传的新头像
            try { await deleteFile(fileKey); } catch { }
            return NextResponse.json({ error: '更新头像失败' }, { status: 500 });
        }

        return NextResponse.json({ avatar_url: avatarUrl });

    } catch (error) {
        console.error('头像上传失败:', error);
        return NextResponse.json({ error: '头像上传失败，请稍后重试' }, { status: 500 });
    }
}

export const dynamic = 'force-dynamic';
export const maxDuration = 30;
