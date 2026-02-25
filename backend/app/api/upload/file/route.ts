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
import { getUserQuotaInfo, updateUserUsage } from '@/lib/quota';
import { fileTypeFromBuffer } from 'file-type';

// 最大文件大小：50MB
const MAX_FILE_SIZE = 50 * 1024 * 1024;

export async function POST(request: NextRequest) {
    try {
        // 从 JWT 获取真实用户 ID（不信任前端传入的 userId）
        const [userId, authError] = getUserId(request);
        if (authError) return authError;

        // 额度校验
        const quotaInfo = await getUserQuotaInfo(userId);
        const { config, remaining, isOverCostCeil } = quotaInfo;
        
        if (isOverCostCeil) {
            return NextResponse.json(
                { 
                    success: false,
                    code: 'OVER_COST_CEILING',
                    message: '您的月度成本已达上限，高成本功能已暂停使用' 
                },
                { status: 402 }
            );
        }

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

        // 额度校验：单文件大小
        const fileSizeMB = file.size / (1024 * 1024);
        if (config.single_file_max_size_mb !== -1 && fileSizeMB > config.single_file_max_size_mb) {
            return NextResponse.json(
                { 
                    success: false,
                    code: 'OVER_QUOTA_FILE_SIZE',
                    message: `单文件大小不能超过 ${config.single_file_max_size_mb}MB`,
                    data: {
                        currentTier: config.tier_code,
                        usedQuota: Math.round(fileSizeMB),
                        totalQuota: config.single_file_max_size_mb,
                        upgradeUrl: '/pricing'
                    }
                },
                { status: 402 }
            );
        }

        // 额度校验：论文数量
        if (remaining.papers !== -1 && remaining.papers <= 0) {
            return NextResponse.json(
                { 
                    success: false,
                    code: 'OVER_QUOTA_PAPER',
                    message: `您的论文数量已达上限（${config.paper_max_count}篇），可升级订阅方案获取更多额度`,
                    data: {
                        currentTier: config.tier_code,
                        usedQuota: quotaInfo.usage.paper_current_count,
                        totalQuota: config.paper_max_count,
                        upgradeUrl: '/pricing'
                    }
                },
                { status: 402 }
            );
        }

        // 额度校验：存储容量
        if (remaining.storage !== -1 && fileSizeMB > remaining.storage) {
            return NextResponse.json(
                { 
                    success: false,
                    code: 'OVER_QUOTA_STORAGE',
                    message: `存储空间不足，还剩 ${remaining.storage}MB，可用升级订阅方案获取更多存储`,
                    data: {
                        currentTier: config.tier_code,
                        usedQuota: Math.round(Number(quotaInfo.usage.storage_used_mb) + fileSizeMB),
                        totalQuota: config.storage_max_capacity_mb,
                        upgradeUrl: '/pricing'
                    }
                },
                { status: 402 }
            );
        }

        // 生成文件存储路径
        const fileKey = generateFileKey(userId, file.name);

        // 读取文件内容为 Buffer
        const fileBuffer = Buffer.from(await file.arrayBuffer());

        // 文件魔数校验：防止攻击者篡改 Content-Type 上传恶意文件
        const typeInfo = await fileTypeFromBuffer(fileBuffer);
        if (!typeInfo || typeInfo.mime !== 'application/pdf') {
            return NextResponse.json(
                { error: '文件签名校验失败：仅支持真实的不可伪造的 PDF 文件' },
                { status: 400 }
            );
        }

        // 强制将文件扩展名改为 .pdf，防止通过修改后缀名绕过检测
        const safeFileKey = fileKey + '.pdf';

        // 服务端上传到 R2
        const r2Client = createR2Client();
        const bucketName = process.env.R2_BUCKET_NAME;
        const publicUrlBase = process.env.R2_PUBLIC_URL;

        await r2Client.send(new PutObjectCommand({
            Bucket: bucketName,
            Key: safeFileKey,
            Body: fileBuffer,
            ContentType: 'application/pdf',
        }));

        // 构建公共访问 URL
        const publicUrl = publicUrlBase
            ? `${publicUrlBase}/${safeFileKey}`
            : `https://${bucketName}.${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${safeFileKey}`;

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
                file_size: file.size,  // 记录原文PDF文件大小
                status: 'uploading',
            })
            .select('*')
            .single();

        if (dbError) {
            console.error('数据库错误:', dbError);
            // 回滚：删除已上传到 R2 的文件，避免孤儿文件
            try {
                await deleteFile(safeFileKey);
                console.log('回滚：已删除 R2 文件', safeFileKey);
            } catch (rollbackErr) {
                console.error('回滚删除 R2 文件失败:', rollbackErr);
            }
            return NextResponse.json(
                { error: '创建论文记录失败' },
                { status: 500 }
            );
        }

        // 更新用量统计：论文数量+1，存储容量增加
        await updateUserUsage(userId, {
            paper_current_count: quotaInfo.usage.paper_current_count + 1,
            storage_used_mb: Number(quotaInfo.usage.storage_used_mb) + fileSizeMB
        });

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
