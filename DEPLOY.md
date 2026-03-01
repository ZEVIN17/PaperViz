# PaperViz 生产环境部署指南

## 📋 部署架构

```
┌─────────────────────────────────────────────────────────────────┐
│                         服务器 (103.251.89.253)                  │
│  ┌────────────────────────────────────────────────────────────┐ │
│  │  Nginx (端口 80/443)                                       │ │
│  │  ├── /          → 静态前端 (dist/)                         │ │
│  │  ├── /api/*    → Next.js 后端 (3001)                      │ │
│  │  ├── /translate → Python 翻译服务 (8000)                  │ │
│  │  └── /docs/*   → 文档文件                                 │ │
│  └────────────────────────────────────────────────────────────┘ │
│                                                                 │
│ ────────────┐ ┌──────────────────────────────────────────────── │
│  │  Docker Compose                                           │ │
│  │  ├── backend (Next.js API)    :3001                      │ │
│  │  ├── python-service            :8000                       │ │
│  │  ├── translation-service       :8001                       │ │
│  │  ├── pdf-service               :8002                       │ │
│  │  ├── python-celery             (Celery Worker)              │ │
│  │  └── redis                     :6379                        │ │
│  └────────────────────────────────────────────────────────────┘ │
│                                                                 │
│  ┌──────────────┐    ┌──────────────┐                         │
│  │ Supabase     │    │ Cloudflare R2 │                         │
│  │ (数据库/认证) │    │ (文件存储)    │                         │
│  └──────────────┘    └──────────────┘                         │
└─────────────────────────────────────────────────────────────────┘
```

## 🚀 一键部署

### 方式一：本地 Docker 部署（开发/测试）

```bash
# 1. 复制环境变量文件
cp .env.production.example .env.production
# 编辑 .env.production，填入真实配置

# 2. 一键部署
./scripts/deploy.sh --local

# 3. 查看服务状态
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs -f
```

### 方式二：远程服务器部署

```bash
# 部署到远程服务器
./scripts/deploy.sh --server --host 103.251.89.253
```

## 🔧 手动部署步骤

### 1. 前端构建

```bash
# 安装依赖
npm install

# 构建前端
npm run build

# 构建产物在 dist/ 目录
```

### 2. 服务器环境准备

```bash
# 安装 Docker 和 Docker Compose
curl -fsSL https://get.docker.com | sh
systemctl enable docker
systemctl start docker

# 安装 Nginx
apt update && apt install nginx

# 配置防火墙
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 22/tcp
ufw enable
```

### 3. 部署后端服务

```bash
# 1. 上传代码到服务器
rsync -avz --exclude='.git' --exclude='node_modules' \
    --exclude='dist' --exclude='.next' ./ user@server:/path/to/paperviz/

# 2. 进入服务器
ssh user@server

# 3. 复制并配置环境变量
cd /path/to/paperviz
cp .env.production.example .env.production
nano .env.production  # 编辑配置

# 4. 启动 Docker 服务
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d

# 5. 检查日志
docker compose logs -f
```

### 4. 配置 Nginx

```bash
# 1. 复制 Nginx 配置
cp nginx/nginx.prod.conf /etc/nginx/sites-available/paperviz
ln -s /etc/nginx/sites-available/paperviz /etc/nginx/sites-enabled/

# 2. 创建前端目录
mkdir -p /var/www/paperviz

# 3. 上传前端构建产物
# (在本地执行)
rsync -avz dist/ user@server:/var/www/paperviz/

# 4. 测试并重启 Nginx
nginx -t
systemctl restart nginx
```

## ⚙️ 环境变量配置

请参考 `.env.production.example` 文件，以下是关键配置：

| 变量 | 说明 | 示例 |
|------|------|------|
| `SUPABASE_URL` | Supabase 项目 URL | `https://xxx.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase 服务密钥 | `eyJ...` |
| `R2_*` | Cloudflare R2 存储配置 | 略 |
| `DASHSCOPE_API_KEY` | 阿里云翻译 API | `sk-...` |
| `LLM_API_KEY` | 对话功能 API | `sk-...` |
| `VITE_APP_URL` | 前端访问地址 | `http://103.251.89.253` |
| `VITE_API_BASE_URL` | 后端 API 地址 | `http://103.251.89.253:3001` |

## 🔍 验证部署

### 检查服务状态

```bash
# Docker 容器状态
docker compose ps

# 各服务健康检查
curl http://localhost:3001/api/health        # 后端
curl http://localhost:8000/health            # Python 服务
curl http://localhost:8001/health            # 翻译服务
curl http://localhost:8002/health            # PDF 服务
```

### 访问测试

| 服务 | 地址 |
|------|------|
| 前端 | http://103.251.89.253 |
| 后端 API | http://103.251.89.253:3001 |
| 翻译 API | http://103.251.89.253/translate/ |

## 🔧 常用操作

### 更新部署

```bash
# 拉取最新代码
git pull

# 重新构建
docker compose -f docker-compose.yml -f docker-compose.prod.yml build

# 重启服务
docker compose -f docker-compose.yml -f docker-compose.prod.yml down
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
```

### 查看日志

```bash
# 查看所有服务日志
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs -f

# 查看特定服务日志
docker compose logs -f backend
docker compose logs -f python-service
```

### 备份数据

```bash
# 备份 Redis 数据
docker cp paperviz-redis:/data/redis-data.rdb ./backup/

# 备份环境配置
cp .env.production ./backup/
```

## 🆘 故障排查

### 服务无法启动

```bash
# 1. 检查日志
docker compose logs service-name

# 2. 检查端口占用
netstat -tlnp | grep PORT

# 3. 检查环境变量
docker compose config
```

### 前端资源 404

```bash
# 检查 dist 目录是否存在
ls -la /var/www/paperviz/dist/

# 检查 Nginx 配置
nginx -t
systemctl status nginx
```

### API 请求失败

```bash
# 检查后端服务
curl http://localhost:3001/api/health

# 检查 Docker 网络
docker network inspect paperviz_paperviz-network

# 检查防火墙
ufw status
```

## 📝 文件结构

```
paperviz/
├── .env.production          # 生产环境配置
├── .env.production.example  # 配置示例
├── docker-compose.yml       # Docker Compose 主配置
├── docker-compose.prod.yml  # 生产环境覆盖配置
├── Dockerfile              # 后端镜像
├── nginx/
│   └── nginx.prod.conf     # Nginx 生产配置
├── scripts/
│   ├── deploy.sh           # 一键部署脚本
│   ├── dev-start.sh        # 开发启动脚本
│   └── check-env.cjs       # 环境检查脚本
├── dist/                   # 前端构建产物
├── backend/                # Next.js 后端源码
├── python_service/         # Python 服务
├── translation_service/    # 翻译服务
├── pdf_service/            # PDF 提取服务
└── docs/                   # 文档
```
