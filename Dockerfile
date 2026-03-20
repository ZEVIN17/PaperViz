# ============================================
# PaperViz 生产环境 Dockerfile
#
# 使用说明：
# 1. 先在本地运行 npm run build 生成 .next/standalone/ (已在 backend 目录完成)
# 2. 构建镜像：docker build -t paperviz:latest .
# 3. 运行容器：docker run -d -p 3001:3001 --env-file .env.production paperviz:latest
# ============================================

# ============================================
# 阶段 1: 运行应用
# ============================================
FROM node:20-alpine AS runner

WORKDIR /app

# 创建非 root 用户
RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

# 复制 package.json 和安装依赖
COPY backend/package*.json ./
RUN npm install

# 复制 Next.js standalone 构建产物
COPY backend/.next/standalone ./

# 复制 Next.js 静态资源
COPY backend/.next/static ./.next/static

# 复制前端静态文件（dist 目录）
COPY dist/ ./dist/

# 注意：public 目录已包含在 Next.js standalone 构建中，无需单独复制

# 创建静态文件目录软链接 (Next.js 需要)
RUN mkdir -p .next/cache || true

# 设置环境变量
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3001
ENV HOSTNAME=0.0.0.0

# 更改文件所有权
RUN chown -R nextjs:nodejs ./

# 切换到非 root 用户
USER nextjs

EXPOSE 3001

# 健康检查
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
    CMD wget --no-verbose --tries=1 --spider http://localhost:3001/api/health || exit 1

# 启动命令
CMD ["node", "server.js"]
