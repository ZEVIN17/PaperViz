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
