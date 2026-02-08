# ============================================
# PaperViz Next.js 后端 Dockerfile
# 多阶段构建优化镜像大小
# ============================================

# 阶段1: 依赖安装
FROM node:20-alpine AS deps

WORKDIR /app

# 安装依赖所需的系统包
RUN apk add --no-cache libc6-compat

# 复制依赖配置文件
COPY backend/package.json backend/package-lock.json* ./

# 安装依赖
RUN npm ci --only=production

# ============================================
# 阶段2: 构建
FROM node:20-alpine AS builder

WORKDIR /app

# 复制依赖
COPY --from=deps /app/node_modules ./node_modules
COPY backend/ .

# 构建应用
ENV NEXT_TELEMETRY_DISABLED 1
RUN npm run build

# ============================================
# 阶段3: 生产运行
FROM node:20-alpine AS runner

WORKDIR /app

ENV NODE_ENV production
ENV NEXT_TELEMETRY_DISABLED 1

# 创建非 root 用户
RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

# 复制构建产物
COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

# 切换到非 root 用户
USER nextjs

# 暴露端口
EXPOSE 3001

ENV PORT 3001
ENV HOSTNAME "0.0.0.0"

# 启动命令
CMD ["node", "server.js"]
