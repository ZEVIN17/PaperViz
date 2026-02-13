/**
 * 全局网络代理配置
 * 
 * 在本地开发环境中，通过代理来访问海外服务（Supabase、R2、DashScope 等）
 * 提高连接稳定性，避免网络超时。
 * 
 * 使用方式：在 Node.js 入口处 import 此文件即可生效
 * 生产环境（香港服务器）不需要代理，会自动跳过
 */

// @ts-ignore - global-agent types may not resolve in all TS configs
import { bootstrap } from 'global-agent';

const proxyUrl = process.env.HTTPS_PROXY || process.env.HTTP_PROXY;

if (proxyUrl) {
    try {
        // 设置 global-agent 需要的环境变量
        process.env.GLOBAL_AGENT_HTTP_PROXY = proxyUrl;
        process.env.GLOBAL_AGENT_HTTPS_PROXY = proxyUrl;
        // 本地请求不走代理
        process.env.GLOBAL_AGENT_NO_PROXY = 'localhost,127.0.0.1,::1';

        bootstrap();

        console.log(`🌐 全局代理已启用: ${proxyUrl}`);
        console.log(`   跳过代理: localhost, 127.0.0.1`);
    } catch (err) {
        console.warn('⚠️ 全局代理配置失败，将使用直连:', (err as Error).message);
    }
} else {
    console.log('🔗 未配置代理，使用直连模式');
}

export {};
