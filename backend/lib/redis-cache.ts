import Redis from 'ioredis';

const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379/1';

// 单例模式避免 Next.js HMR 导致连接过多
const globalForRedis = global as unknown as { redis: Redis };

export const redisClient = globalForRedis.redis || new Redis(redisUrl);

if (process.env.NODE_ENV !== 'production') {
    globalForRedis.redis = redisClient;
}

export async function getCache<T>(key: string): Promise<T | null> {
    try {
        const data = await redisClient.get(key);
        if (!data) return null;
        return JSON.parse(data) as T;
    } catch (e) {
        console.error('Redis get error:', e);
        return null;
    }
}

export async function setCache(key: string, value: any, ttlSeconds: number = 3600): Promise<void> {
    try {
        await redisClient.set(key, JSON.stringify(value), 'EX', ttlSeconds);
    } catch (e) {
        console.error('Redis set error:', e);
    }
}

/**
 * 基于 Redis 的简单限流器
 * @param key 限流的唯一标识（可以是 userId 或 IP）
 * @param limit 限制的最大次数
 * @param windowSeconds 限制的时间窗口（秒）
 * @returns 是否允许通过 (true: 允许, false: 触发限流)
 */
export async function rateLimit(key: string, limit: number = 15, windowSeconds: number = 60): Promise<boolean> {
    const startTime = Date.now();
    try {
        const rateKey = `rate_limit:${key}`;
        const currentCount = await redisClient.incr(rateKey);

        // 如果是第一次请求，设置过期时间
        if (currentCount === 1) {
            await redisClient.expire(rateKey, windowSeconds);
        }

        const elapsed = Date.now() - startTime;
        if (elapsed > 1000) {
            console.warn(`[rateLimit] Slow Redis operation: key=${key}, elapsed=${elapsed}ms`);
        }

        return currentCount <= limit;
    } catch (error) {
        console.error('Rate limit error:', error);
        console.error('Rate limit key:', key);
        console.error('Rate limit elapsed:', Date.now() - startTime, 'ms');
        return true; // 缓存故障时默认放行（Fail-Open）
    }
}
