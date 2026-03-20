/**
 * PaperViz 前端缓存层
 * 使用 localStorage + 内存缓存，减少重复网络请求
 */

interface CacheEntry<T> {
    data: T;
    timestamp: number;
    ttl: number; // 毫秒
}

// 内存缓存（页面生命周期内有效，比 localStorage 更快）
const memoryCache = new Map<string, CacheEntry<any>>();

// 默认 TTL: 5 分钟
const DEFAULT_TTL = 5 * 60 * 1000;

// 短 TTL: 1 分钟（适用于频繁变化的数据）
export const SHORT_TTL = 1 * 60 * 1000;

// 长 TTL: 30 分钟（适用于不常变化的数据）
export const LONG_TTL = 30 * 60 * 1000;

/**
 * 从缓存获取数据
 */
function getFromCache<T>(key: string): T | null {
    // 优先从内存缓存读取
    const memEntry = memoryCache.get(key);
    if (memEntry && Date.now() - memEntry.timestamp < memEntry.ttl) {
        return memEntry.data as T;
    }

    // 内存过期则删除
    if (memEntry) {
        memoryCache.delete(key);
    }

    // 尝试从 localStorage 读取
    try {
        const stored = localStorage.getItem(`pviz_cache_${key}`);
        if (stored) {
            const entry: CacheEntry<T> = JSON.parse(stored);
            if (Date.now() - entry.timestamp < entry.ttl) {
                // 回填到内存缓存
                memoryCache.set(key, entry);
                return entry.data;
            }
            // 过期则删除
            localStorage.removeItem(`pviz_cache_${key}`);
        }
    } catch {
        // localStorage 解析失败，忽略
    }

    return null;
}

/**
 * 写入缓存
 */
function setCache<T>(key: string, data: T, ttl: number = DEFAULT_TTL): void {
    const entry: CacheEntry<T> = { data, timestamp: Date.now(), ttl };

    // 写入内存
    memoryCache.set(key, entry);

    // 写入 localStorage（持久化）
    try {
        localStorage.setItem(`pviz_cache_${key}`, JSON.stringify(entry));
    } catch {
        // localStorage 满了或不可用，忽略
    }
}

/**
 * 清除指定缓存
 */
export function invalidateCache(keyPattern: string): void {
    // 清除内存缓存
    for (const key of memoryCache.keys()) {
        if (key.includes(keyPattern)) {
            memoryCache.delete(key);
        }
    }

    // 清除 localStorage 缓存
    try {
        for (let i = localStorage.length - 1; i >= 0; i--) {
            const storageKey = localStorage.key(i);
            if (storageKey?.startsWith('pviz_cache_') && storageKey.includes(keyPattern)) {
                localStorage.removeItem(storageKey);
            }
        }
    } catch {
        // 忽略错误
    }
}

/**
 * 清除所有缓存
 */
export function clearAllCache(): void {
    memoryCache.clear();
    try {
        for (let i = localStorage.length - 1; i >= 0; i--) {
            const key = localStorage.key(i);
            if (key?.startsWith('pviz_cache_')) {
                localStorage.removeItem(key);
            }
        }
    } catch {
        // 忽略错误
    }
}

/**
 * 带缓存的异步请求封装
 * - 优先返回缓存数据（若存在）
 * - 同时后台发起网络请求更新缓存（stale-while-revalidate 策略）
 *
 * @param key 缓存键
 * @param fetcher 异步获取函数
 * @param ttl 缓存有效期（毫秒）
 * @param onUpdate 后台刷新完成后的回调（用于更新 UI）
 */
export async function cachedFetch<T>(
    key: string,
    fetcher: () => Promise<T>,
    ttl: number = DEFAULT_TTL,
    onUpdate?: (data: T) => void,
): Promise<T> {
    const cached = getFromCache<T>(key);

    if (cached) {
        // 有缓存：立即返回缓存，后台静默刷新
        fetcher().then(freshData => {
            setCache(key, freshData, ttl);
            onUpdate?.(freshData);
        }).catch(() => {
            // 后台刷新失败不影响已返回的缓存数据
        });
        return cached;
    }

    // 无缓存：等待网络请求
    const data = await fetcher();
    setCache(key, data, ttl);
    return data;
}
