# ============================================
# PaperViz 生产环境 Dockerfile (多阶段构建)
#
# 使用说明：
# 1. 先在服务器上运行 npm run build 生成 .next/standalone/
# 2. 构建镜像：docker build -t paperviz:latest .
# 3. 运行容器：docker run -d -p 3001:3001 --env-file .env.production paperviz:latest
#
# 构建参数：
# --build-arg NODE_ENV=production
# ============================================

# ============================================
# 阶段 1: 构建依赖
# ============================================
FROM node:20-alpine AS deps

WORKDIR /app

# 复制 package.json
COPY backend/package*.json ./

# 使用 npm ci 替代 npm install，确保依赖版本确定性
RUN npm ci --production=false

# ============================================
# 阶段 2: 构建应用
# ============================================
FROM node:20-alpine AS builder

WORKDIR /app

# 从上一阶段复制 node_modules
COPY --from=deps /app/node_modules ./node_modules
COPY backend/package*.json ./

# 设置构建环境变量
ARG NODE_ENV=production
ENV NODE_ENV=$NODE_ENV

# 构建 Next.js 应用
RUN npm run build

# ============================================
# 阶段 3: 运行应用
# ============================================
FROM node:20-alpine AS runner

WORKDIR /app

# 创建非 root 用户
RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

# 从构建阶段复制产物
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
COPY --from=builder /app/dist ./dist

# 创建静态文件目录软链接 (Next.js 需要)
RUN mkdir -p .next/cache

# 设置环境变量
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3001
ENV HOSTNAME=0.0.0.0

# 更改文件所有权
RUN chown nextjs:nodejs . && \
    chown -R nextjs:nodejs .next

# 切换到非 root 用户
USER nextjs

EXPOSE 3001

# 健康检查
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
    CMD wget --no-verbose --tries=1 --spider http://localhost:3001/api/health || exit 1

# 启动命令
CMD ["node", "server.js"]
