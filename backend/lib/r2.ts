/**
 * Cloudflare R2 (S3 兼容) 客户端配置
 * 用于文件上传预签名 URL 生成
 */

import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { NodeHttpHandler } from '@smithy/node-http-handler';
import { HttpsProxyAgent } from 'https-proxy-agent';

// 环境变量
const R2_ACCOUNT_ID = process.env.R2_ACCOUNT_ID;
const R2_ACCESS_KEY_ID = process.env.R2_ACCESS_KEY_ID;
const R2_SECRET_ACCESS_KEY = process.env.R2_SECRET_ACCESS_KEY;
const R2_BUCKET_NAME = process.env.R2_BUCKET_NAME;
const R2_PUBLIC_URL = process.env.R2_PUBLIC_URL; // 可选：自定义域名

// 验证环境变量
function validateR2Config() {
    if (!R2_ACCOUNT_ID) throw new Error('缺少环境变量: R2_ACCOUNT_ID');
    if (!R2_ACCESS_KEY_ID) throw new Error('缺少环境变量: R2_ACCESS_KEY_ID');
    if (!R2_SECRET_ACCESS_KEY) throw new Error('缺少环境变量: R2_SECRET_ACCESS_KEY');
    if (!R2_BUCKET_NAME) throw new Error('缺少环境变量: R2_BUCKET_NAME');
}

/**
 * 创建 R2 S3 客户端
 */
export function createR2Client(): S3Client {
    validateR2Config();

    const config: any = {
        region: 'auto',
        endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
        credentials: {
            accessKeyId: R2_ACCESS_KEY_ID!,
            secretAccessKey: R2_SECRET_ACCESS_KEY!,
        },
    };

    // 如果配置了代理，使用代理
    const proxyUrl = process.env.HTTPS_PROXY || process.env.HTTP_PROXY;
    if (proxyUrl) {
        console.log('使用代理连接 R2:', proxyUrl);
        const agent = new HttpsProxyAgent(proxyUrl);
        config.requestHandler = new NodeHttpHandler({
            httpAgent: agent,
            httpsAgent: agent,
        });
    }

    return new S3Client(config);
}

/**
 * 生成预签名上传 URL
 * @param key 文件在存储桶中的路径
 * @param contentType 文件 MIME 类型
 * @param expiresIn URL 有效期（秒），默认 3600（1小时）
 */
export async function generatePresignedUploadUrl(
    key: string,
    contentType: string,
    expiresIn: number = 3600
): Promise<{ uploadUrl: string; publicUrl: string }> {
    validateR2Config();

    const client = createR2Client();

    const command = new PutObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: key,
        ContentType: contentType,
    });

    const uploadUrl = await getSignedUrl(client, command, { expiresIn });

    // 构建公共访问 URL
    // 如果配置了自定义域名则使用，否则使用默认的 R2 URL
    const publicUrl = R2_PUBLIC_URL
        ? `${R2_PUBLIC_URL}/${key}`
        : `https://${R2_BUCKET_NAME}.${R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${key}`;

    return { uploadUrl, publicUrl };
}

/**
 * 生成上传文件的存储路径
 * @param userId 用户 ID
 * @param filename 原始文件名
 */
export function generateFileKey(userId: string, filename: string): string {
    const timestamp = Date.now();
    const sanitizedFilename = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    return `papers/${userId}/${timestamp}_${sanitizedFilename}`;
}

/**
 * 删除 R2 中的文件
 * @param key 文件在存储桶中的路径
 */
export async function deleteFile(key: string): Promise<void> {
    validateR2Config();

    const client = createR2Client();

    try {
        await client.send(new DeleteObjectCommand({
            Bucket: R2_BUCKET_NAME,
            Key: key,
        }));
        console.log(`R2 文件删除成功: ${key}`);
    } catch (error) {
        console.error(`R2 文件删除失败: ${key}`, error);
        throw error;
    }
}
