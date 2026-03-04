# ============================================
# PaperViz 生产环境 Dockerfile
#
# 使用说明：
# 1. 先在服务器上运行 npm run build 生成 .next/standalone/
# 2. 构建镜像：docker build -t paperviz_backend:latest .
# 3. 运行容器：docker run -d -p 3001:3001 --env-file .env.production paperviz_backend:latest
# ============================================
FROM node:20-alpine

WORKDIR /app

# 复制后端 package.json 和依赖
COPY backend/package*.json ./
RUN npm install --production

# 复制后端 package.json（standalone 模式需要）
COPY backend/package.json ./

# 复制 Next.js standalone 构建产物
COPY backend/.next/standalone/ ./

# 复制前端静态文件（dist 目录）
COPY dist/ ./dist/

# 环境变量
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3001
ENV HOSTNAME=0.0.0.0

EXPOSE 3001

# 启动命令
CMD ["node", "server.js"]
