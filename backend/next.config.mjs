/** @type {import('next').NextConfig} */
const nextConfig = {
    // Docker 独立模式部署
    output: 'standalone',

    // 启用 App Router
    experimental: {
        serverActions: {
            allowedOrigins: process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(',') : ['localhost:3000', 'localhost:3001'],
        },
    },

    // 环境变量注入（仅非敏感变量，禁止注入 SERVICE_ROLE_KEY 等密钥）
    env: {
        SUPABASE_URL: process.env.SUPABASE_URL,
        SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
    },

    // CORS 配置（允许前端访问）
    async headers() {
        return [
            {
                source: '/api/:path*',
                headers: [
                    { key: 'Access-Control-Allow-Credentials', value: 'true' },
                    { key: 'Access-Control-Allow-Origin', value: '*' },
                    { key: 'Access-Control-Allow-Methods', value: 'GET,DELETE,PATCH,POST,PUT,OPTIONS' },
                    { key: 'Access-Control-Allow-Headers', value: 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization, x-user-id, x-force-thinking' },
                ],
            },
        ];
    },
};

export default nextConfig;
