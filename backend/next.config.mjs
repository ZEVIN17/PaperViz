/** @type {import('next').NextConfig} */
const nextConfig = {
    output: 'standalone',

    experimental: {
        serverActions: {
            allowedOrigins: process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(',') : ['localhost:3000', 'localhost:3001', 'paperviz.top', 'https://paperviz.top'],
        },
    },

    env: {
        SUPABASE_URL: process.env.SUPABASE_URL,
        SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
    },
};

export default nextConfig;
