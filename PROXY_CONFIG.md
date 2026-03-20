# PaperViz 网络代理配置说明

> **用途**：本项目在中国大陆本地开发时，需要通过代理访问海外服务（Supabase、Cloudflare R2 等）。  
> **部署到香港/海外服务器后，应移除或不配置代理相关环境变量，系统会自动回退到直连模式。**

---

## 一、需要代理的外部服务

| 服务 | 域名 | 用途 | 是否需要代理 |
|------|------|------|:---:|
| Supabase (REST API) | `tpfwkxzoiwtqpdyvtuho.supabase.co` | 数据库 CRUD | ✅ 大陆需要 |
| Supabase (Direct DB) | `db.tpfwkxzoiwtqpdyvtuho.supabase.co:5432` | PostgreSQL 直连 | ✅ 大陆需要 |
| Cloudflare R2 | `16deb37eaf4c377be5b85cfe9d2c03db.r2.cloudflarestorage.com` | PDF 文件上传 | ✅ 大陆需要 |
| R2 公开访问 | `pub-85526d2ec95d4a478180ed2c61239ea4.r2.dev` | PDF 文件下载/阅读 | ✅ 大陆需要 |
| DashScope (阿里云) | `dashscope.aliyuncs.com` | LLM / 翻译 / 聊天 | ❌ 国内服务，无需代理 |
| PaddleOCR (百度飞桨) | `ob6bi8k0a2h0legc.aistudio-app.com` | OCR 版面解析 | ❌ 国内服务，无需代理 |

---

## 二、代理环境变量

### 2.1 后端 Next.js（`backend/.env.local`）

```dotenv
# 网络代理配置 —— 本地开发时设置，部署到香港/海外服务器时删除这两行
HTTP_PROXY=http://127.0.0.1:7897
HTTPS_PROXY=http://127.0.0.1:7897
```

- 当前使用的本地代理地址：`http://127.0.0.1:7897`
- **部署时操作**：删除或注释掉这两行即可，所有代理逻辑会自动跳过

### 2.2 Python 服务（`python_service/.env`）

Python 服务当前 **未配置代理**。如需在大陆环境访问海外服务，可添加：

```dotenv
# 可选：Python 服务代理（大陆开发时启用）
HTTP_PROXY=http://127.0.0.1:7897
HTTPS_PROXY=http://127.0.0.1:7897
```

> 注：Python 服务目前主要调用 DashScope（国内）和 PaddleOCR（国内），通常不需要代理。
> 但访问 Supabase 和 R2 时可能需要。

---

## 三、代理实现代码位置

### 3.1 全局代理（global-agent）

**文件**：`backend/lib/proxy.ts`  
**加载方式**：`backend/instrumentation.ts`（Next.js 服务启动时自动加载）  
**作用**：拦截所有 Node.js 出站 HTTP/HTTPS 请求，自动走代理  
**依赖包**：`global-agent@^4.1.2`、`@types/global-agent@^3.0.0`

```
逻辑：
1. 检查 HTTPS_PROXY 或 HTTP_PROXY 环境变量
2. 有值 → 调用 global-agent bootstrap()，全局拦截出站请求
3. 无值 → 跳过，直连模式
4. localhost/127.0.0.1 请求不走代理
```

**部署改动**：无需修改代码，只需不设置环境变量即可。

---

### 3.2 Supabase 客户端代理

**文件**：`backend/lib/supabase.ts`  
**作用**：为 Supabase JS 客户端配置自定义 fetch，使 REST API 请求走代理  
**依赖包**：`https-proxy-agent@^7.0.6`

```
逻辑：
1. 读取 HTTPS_PROXY / HTTP_PROXY 环境变量
2. 有值 → 创建 HttpsProxyAgent → 注入到 Supabase createClient 的 global.fetch
3. 无值 → 使用默认 fetch（直连）
```

**涉及函数**：
- `createSupabaseClient()` — 匿名客户端（RLS 模式）
- `createSupabaseAdmin()` — 服务角色客户端（绕过 RLS）

**部署改动**：无需修改代码，只需不设置环境变量即可。

---

### 3.3 Cloudflare R2 客户端代理

**文件**：`backend/lib/r2.ts`  
**作用**：为 AWS S3 SDK（R2 兼容）配置 HTTP 代理，使文件上传走代理  
**依赖包**：`https-proxy-agent@^7.0.6`、`@smithy/node-http-handler`（AWS SDK 内置）

```
逻辑：
1. 读取 HTTPS_PROXY / HTTP_PROXY 环境变量
2. 有值 → 创建 HttpsProxyAgent → 注入到 S3Client 的 requestHandler (NodeHttpHandler)
3. 无值 → 使用默认 HTTP handler（直连）
```

**涉及函数**：
- `createR2Client()` — 创建 S3 客户端实例

**部署改动**：无需修改代码，只需不设置环境变量即可。

---

### 3.4 Next.js Instrumentation Hook

**文件**：`backend/instrumentation.ts`  
**作用**：Next.js 服务端启动时，自动加载 `lib/proxy.ts` 初始化全局代理  

```typescript
export async function register() {
    if (process.env.NEXT_RUNTIME === 'nodejs') {
        await import('./lib/proxy');
    }
}
```

**部署改动**：无需修改，文件可以保留。无代理环境变量时 proxy.ts 会打印"使用直连模式"并跳过。

---

## 四、代理相关 NPM 依赖

在 `backend/package.json` 中：

```json
{
  "dependencies": {
    "global-agent": "^4.1.2",
    "https-proxy-agent": "^7.0.6"
  },
  "devDependencies": {
    "@types/global-agent": "^3.0.0"
  }
}
```

> 这些包在生产环境也会安装，但不设置环境变量时不会启用代理逻辑，**无性能开销**。

---

## 五、部署到云端服务器的操作清单

### 场景 A：部署到香港/海外服务器（推荐）

由于香港服务器可直连 Supabase 和 R2，**无需任何代理**：

- [ ] `backend/.env.local`（或云端环境变量面板）：**不设置** `HTTP_PROXY` 和 `HTTPS_PROXY`
- [ ] `python_service/.env`：**不设置** `HTTP_PROXY` 和 `HTTPS_PROXY`
- [ ] 代码无需任何修改
- [ ] 启动后控制台应打印：`🔗 未配置代理，使用直连模式`

### 场景 B：部署到大陆服务器

如果部署在大陆服务器（如阿里云/腾讯云），仍需代理访问海外服务：

- [ ] 在大陆服务器上搭建或配置代理（如 Clash、V2Ray 等）
- [ ] `backend/.env.local`：设置 `HTTP_PROXY` 和 `HTTPS_PROXY` 为服务器上的代理地址
- [ ] `python_service/.env`：同上
- [ ] 示例：`HTTP_PROXY=http://127.0.0.1:7890`（根据实际代理端口修改）

### 场景 C：使用 Vercel 部署后端

Vercel 的 Serverless Functions 运行在海外节点：

- [ ] Vercel 项目设置中：**不添加** `HTTP_PROXY` 和 `HTTPS_PROXY` 环境变量
- [ ] 代码无需任何修改
- [ ] `global-agent` 和 `https-proxy-agent` 包可以保留，不影响运行

---

## 六、快速验证代理状态

启动后端服务后，查看终端日志：

```
# 代理已启用（本地开发）
🌐 全局代理已启用: http://127.0.0.1:7897
   跳过代理: localhost, 127.0.0.1
使用代理连接 R2: http://127.0.0.1:7897

# 代理未启用（生产环境）
🔗 未配置代理，使用直连模式
```

---

## 七、文件索引

| 文件路径 | 说明 |
|---------|------|
| `backend/.env.local` | 代理环境变量（第 22-23 行） |
| `backend/lib/proxy.ts` | 全局代理初始化 |
| `backend/lib/supabase.ts` | Supabase 客户端代理注入 |
| `backend/lib/r2.ts` | R2/S3 客户端代理注入 |
| `backend/instrumentation.ts` | Next.js 启动钩子，加载全局代理 |
| `backend/package.json` | 代理相关依赖声明 |
| `python_service/.env` | Python 服务环境变量（当前无代理配置） |
