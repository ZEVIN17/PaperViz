/**
 * Next.js Instrumentation Hook
 * 在服务端启动时初始化全局配置（如网络代理）
 * 
 * See: https://nextjs.org/docs/app/building-your-application/optimizing/instrumentation
 */

export async function register() {
    // 仅在 Node.js 服务端运行
    if (process.env.NEXT_RUNTIME === 'nodejs') {
        await import('./lib/proxy');
    }
}
