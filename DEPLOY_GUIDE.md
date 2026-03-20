# PaperViz 生产环境部署完整指南
# 域名: paperviz.top

## 一、部署架构

```
┌─────────────────────────────────────────────────────────────────┐
│                     服务器 (paperviz.top)                        │
│                                                                 │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │  Nginx (端口 38575)                                    │   │
│  │  http://paperviz.top:38575 → 前端 (dist/)            │   │
│  │  http://paperviz.top:38575/api/* → Next.js (:3001)  │   │
│  │  http://paperviz.top:38575/translate/* → 翻译 (:8001)│   │
│  └──────────────────────────────────────────────────────────┘   │
│                                                                 │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │  Docker Compose                                         │   │
│  │  ├── backend           :3001  (Next.js API)           │   │
│  │  ├── python-service    :8000  (ETL 服务)              │   │
│  │  ├── python-celery     -       (Celery Worker)         │   │
│  │  ├── translation-service:8001  (翻译微服务)            │   │
│  │  ├── pdf-service      :8002  (PDF 提取服务)           │   │
│  │  └── redis            :6379  (消息队列)               │   │
│  └──────────────────────────────────────────────────────────┘   │
│                                                                 │
│  ┌──────────────┐    ┌──────────────┐                         │
│  │ Supabase     │    │ Cloudflare R2 │                         │
│  │ (数据库/认证) │    │ (文件存储)    │                         │
│  └──────────────┘    └──────────────┘                         │
└─────────────────────────────────────────────────────────────────┘
```

---

## 二、服务器环境准备

### 2.1 安装 Docker

```bash
# 安装 Docker
curl -fsSL https://get.docker.com | sh

# 启动并设置开机自启
systemctl enable docker
systemctl start docker

# 验证
docker --version
docker compose version
```

### 2.2 安装 Nginx

```bash
# 安装 Nginx
apt update
apt install nginx curl
```

### 2.3 配置防火墙

```bash
ufw allow 22/tcp   # SSH
ufw allow 38575/tcp  # 主端口
ufw enable
```

---

## 三、环境变量配置 (.env.production)

### 3.1 创建生产环境配置文件

在服务器上创建 `/var/www/paperviz/.env.production`：

```bash
# ==================== 基础配置 ====================
NODE_ENV=production
APP_ENV=production

# ==================== Supabase (数据库/认证) ====================
SUPABASE_URL=https://qnqchnwpkapktcbloivh.supabase.co
SUPABASE_ANON_KEY=your-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
SUPABASE_JWT_SECRET=your-jwt-secret

# ==================== Cloudflare R2 (文件存储) ====================
R2_ACCOUNT_ID=16deb37eaf4c377be5b85cfe9d2c03db
R2_ACCESS_KEY_ID=61331513be61ce65bb1f1f5653bdc3f0
R2_SECRET_ACCESS_KEY=your-secret-key
R2_BUCKET_NAME=paperviz-production
R2_PUBLIC_URL=https://pub-05d2f05c370a46deb7d9b262f9c65e8d.r2.dev

# ==================== 内部服务 URL (Docker 网络) ====================
# ⚠️ 这些是 Docker 内部通信地址，不要修改
PYTHON_SERVICE_URL=http://python-service:8000
TRANSLATION_SERVICE_URL=http://translation-service:8000
PDF_SERVICE_URL=http://pdf-service:8000
REDIS_URL=redis://redis:6379/1

# ==================== Celery / Redis ====================
CELERY_BROKER_URL=redis://redis:6379/0
CELERY_RESULT_BACKEND=redis://redis:6379/1

# ==================== AI 服务 ====================
DASHSCOPE_API_KEY=your-dashscope-key
LLM_API_KEY=your-llm-key
LLM_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
LLM_MODEL=qwen-plus

# ==================== 安全配置 ====================
# ⚠️ 改为自己的随机字符串
OCR_CALLBACK_SECRET=your-random-secret
TRANSLATION_CALLBACK_SECRET=your-random-secret

# ==================== 前端配置 (域名 + 端口) ====================
# ⚠️ 改为你的域名和端口
VITE_APP_URL=http://paperviz.top:38575
VITE_API_BASE_URL=http://paperviz.top:38575

# ==================== 允许的源 ====================
# ⚠️ 改为你的域名和端口
ALLOWED_ORIGINS=http://paperviz.top:38575

# ==================== 时区 ====================
TZ=Asia/Shanghai
```

### 3.2 关键配置说明

| 配置项 | 值 | 说明 |
|--------|-----|------|
| `VITE_APP_URL` | `http://paperviz.top:38575` | 前端访问地址 |
| `VITE_API_BASE_URL` | `http://paperviz.top:38575` | 后端 API 地址 |
| `ALLOWED_ORIGINS` | `http://paperviz.top:38575` | CORS 允许的源 |
| `TRANSLATION_SERVICE_URL` | `http://translation-service:8000` | Docker 内部翻译服务 |
| `PDF_SERVICE_URL` | `http://pdf-service:8000` | Docker 内部 PDF 服务 |

---

## 四、Nginx 配置

### 4.1 创建 Nginx 配置文件

```bash
# 创建配置文件
nano /etc/nginx/sites-available/paperviz
```

内容如下：

```nginx
# HTTP 配置 (端口 38575)
server {
    listen 38575;
    server_name paperviz.top www.paperviz.top;
    
    # 前端静态文件
    location / {
        root /var/www/paperviz/dist;
        index index.html;
        try_files $uri $uri/ /index.html;
        
        # 缓存静态资源
        location ~* \.(js|css|png|jpg|jpeg|gif|ico|svg|woff|woff2)$ {
            expires 1y;
            add_header Cache-Control "public, immutable";
        }
    }
    
    # 后端 API 代理
    location /api/ {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
    
    # 翻译服务代理
    location /translate/ {
        proxy_pass http://127.0.0.1:8001/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
    
    # PDF 服务代理
    location /pdf/ {
        proxy_pass http://127.0.0.1:8002/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
    
    # 文档
    location /docs/ {
        alias /var/www/paperviz/dist/docs/;
    }
}
```
            expires 1y;
            add_header Cache-Control "public, immutable";
        }
    }
    
    # 后端 API 代理
    location /api/ {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
    
    # 翻译服务代理
    location /translate/ {
        proxy_pass http://127.0.0.1:8001/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
    
    # PDF 服务代理
    location /pdf/ {
        proxy_pass http://127.0.0.1:8002/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
    
    # 文档
    location /docs/ {
        alias /var/www/paperviz/dist/docs/;
    }
}
```

### 4.2 启用配置

```bash
# 启用站点
ln -s /etc/nginx/sites-available/paperviz /etc/nginx/sites-enabled/

# 测试配置
nginx -t

# 重启 Nginx
systemctl restart nginx
```

### 4.3 启用配置

```bash
# 启用站点
ln -s /etc/nginx/sites-available/paperviz /etc/nginx/sites-enabled/

# 测试配置
nginx -t

# 重启 Nginx
systemctl restart nginx
```

---

## 五、部署步骤

### 5.1 本地构建 (推荐)

```bash
# 进入项目目录
cd /Applications/paperviz

# 安装依赖
npm install

# 构建前端
npm run build

# 构建 Docker 镜像
docker compose -f docker-compose.yml -f docker-compose.prod.yml build
```

### 5.2 同步到服务器

```bash
# 同步代码 (排除 node_modules, .git, dist 等)
rsync -avz --exclude='.git' \
    --exclude='node_modules' \
    --exclude='dist' \
    --exclude='.next' \
    --exclude='venv' \
    --exclude='__pycache__' \
    --exclude='*.pyc' \
    --exclude='.env*' \
    --exclude='*.log' \
    --exclude='.DS_Store' \
    /Applications/paperviz/ root@paperviz.top:/var/www/paperviz/
```

### 5.3 服务器上配置

```bash
# SSH 登录服务器
ssh root@paperviz.top

# 进入项目目录
cd /var/www/paperviz

# 创建生产环境配置文件
nano .env.production

# 粘贴上面第三节的配置内容
```

### 5.4 启动服务

```bash
# 启动所有服务
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d

# 查看日志
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs -f

# 检查状态
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps
```

---

## 六、验证部署

### 6.1 检查容器状态

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps
```

预期输出：
```
NAME                      IMAGE                    STATUS          PORTS
paperviz-backend          paperviz-backend         Up (healthy)    0.0.0.0:3001->3001/tcp
paperviz-python-service  paperviz-python-service Up (healthy)    0.0.0.0:8000->8000/tcp
paperviz-translation      paperviz-translation     Up (healthy)    0.0.0.0:8001->8000/tcp
paperviz-pdf-service     paperviz-pdf-service    Up (healthy)    0.0.0.0:8002->8000/tcp
paperviz-python-celery   paperviz-python-celery   Up             (no ports)
paperviz-redis           redis:7.0-alpine         Up (healthy)   6379/tcp
```

### 6.2 健康检查

```bash
# 后端 API
curl http://paperviz.top:38575/api/health

# Python 服务
curl http://localhost:8000/health

# 翻译服务
curl http://localhost:8001/health

# PDF 服务
curl http://localhost:8002/health
```

### 6.3 外部访问测试

| 服务 | 地址 |
|------|------|
| 前端 | http://paperviz.top:38575 |
| 后端 API | http://paperviz.top:38575/api/health |
| 翻译 API | http://paperviz.top:38575/translate/health |

---

## 七、常见问题排查

### ❌ 问题 1：容器启动失败

```bash
# 查看日志
docker compose logs backend
docker compose logs python-service

# 常见原因：环境变量缺失
# 检查 .env.production 是否存在且配置正确
cat .env.production | grep -E "^(SUPABASE|R2|DASHSCOPE)"
```

### ❌ 问题 2：后端无法连接翻译服务

```bash
# 确认服务间通信正常
docker exec paperviz-backend curl -f http://translation-service:8000/health

# 检查环境变量
docker exec paperviz-backend env | grep TRANSLATION
```

### ❌ 问题 3：前端资源 404

```bash
# 确认前端已构建
ls -la dist/

# 重新构建
npm run build

# 同步到服务器
rsync -avz dist/ root@paperviz.top:/var/www/paperviz/dist/
```

### ❌ 问题 4：端口 38575 无法访问

```bash
# 检查 Nginx 是否正常运行
systemctl status nginx

# 检查端口是否监听
netstat -tlnp | grep 38575

# 检查防火墙
ufw status
```

---

## 八、日常维护

### 8.1 更新部署

```bash
# 本地构建
npm run build
docker compose -f docker-compose.yml -f docker-compose.prod.yml build

# 同步到服务器
rsync -avz --exclude='.git' --exclude='node_modules' --exclude='dist' --exclude='.next' --exclude='.env*' . root@paperviz.top:/var/www/paperviz/

# 服务器上重启
docker compose -f docker-compose.yml -f docker-compose.prod.yml down
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
```

### 8.2 查看日志

```bash
# 所有服务
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs -f

# 特定服务
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs -f backend
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs -f translation-service
```

### 8.3 备份数据

```bash
# 备份 Redis
docker cp paperviz-redis:/data/redis-data.rdb ./backup/

# 备份环境配置
cp .env.production ./backup/
```

---

## 九、部署检查清单

- [ ] 服务器已安装 Docker 和 Docker Compose
- [ ] 服务器已安装 Nginx
- [ ] 域名已解析到服务器 IP
- [ ] `.env.production` 文件已创建且配置正确
- [ ] Nginx 配置已生效
- [ ] 所有 Docker 镜像构建成功
- [ ] 所有容器状态为 `Up (healthy)`
- [ ] 健康检查端点返回 200
- [ ] 前端可通过 http://paperviz.top:38575 访问
- [ ] API 请求可正常处理
