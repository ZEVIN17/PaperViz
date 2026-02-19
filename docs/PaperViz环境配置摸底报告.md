# PaperViz 项目环境配置摸底报告

> 基于项目全量真实代码梳理，所有结论均标注对应文件路径与行号。

---

## 一、当前项目环境配置总览

### 1.1 环境配置文件清单

| 文件路径 | 用途 | 备注 |
|---------|------|------|
| `/.env` | 根目录主配置 | Docker Compose、Vite 前端共用；含 Supabase、R2、LLM、翻译限制等 |
| `/.env.local` | 根目录本地覆盖 | 覆盖部分变量，含不完整/占位符的 Supabase 配置 |
| `/backend/.env` | 后端主配置 | Next.js API 用；含 Supabase、R2、LLM、PaddleOCR、JWT、OCR 回调、Celery 等 |
| `/backend/.env.local` | 后端本地覆盖 | 覆盖部分变量；含 DATABASE_URL、代理、LLM_PROVIDER 等 |

**说明**：项目不存在 `.env.example`，`.gitignore` 第 19 行有 `!.env.example`，允许提交示例文件，但当前未创建。Python 服务没有独立的 `python_service/.env`，通过 `config.py` 从「项目根 / backend」加载。

---

### 1.2 各文件核心变量清单

#### 根目录 `/.env`
- **Vite 前端**：`VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY`、`VITE_API_BASE_URL`、`VITE_PYTHON_SERVICE_URL`
- **Supabase**：`SUPABASE_URL`、`SUPABASE_ANON_KEY`、`SUPABASE_SERVICE_ROLE_KEY`
- **R2**：`R2_ACCOUNT_ID`、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY`、`R2_BUCKET_NAME`、`R2_PUBLIC_URL`
- **LLM**：`DASHSCOPE_API_KEY`、`LLM_API_KEY`、`LLM_BASE_URL`、`LLM_TRANSLATE_MODEL`、`LLM_CHAT_MODEL`
- **PDF2ZH**：`PDF2ZH_SERVICE`、`PDF2ZH_THREAD`
- **翻译限制**：`TRANSLATE_MAX_FILE_SIZE`、`TRANSLATE_MAX_PAGES`、`TRANSLATE_TASK_TIMEOUT`

#### 根目录 `/.env.local`
- `GEMINI_API_KEY`（占位符）、`VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY`、`VITE_PYTHON_SERVICE_URL`、`VITE_API_BASE_URL`
- R2 相关：`R2_ACCOUNT_ID`、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY`、`R2_BUCKET_NAME`、`R2_PUBLIC_URL`  
- **注意**：`VITE_SUPABASE_ANON_KEY` 为截断/占位值，与完整 JWT 不符

#### `backend/.env`
- **Supabase**：`SUPABASE_URL`、`SUPABASE_ANON_KEY`、`SUPABASE_SERVICE_ROLE_KEY`
- **R2**：`R2_ACCOUNT_ID`、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY`、`R2_BUCKET_NAME`、`R2_PUBLIC_URL`
- **LLM**：`DASHSCOPE_API_KEY`、`LLM_API_KEY`、`LLM_BASE_URL`、`LLM_TRANSLATE_MODEL`、`LLM_CHAT_MODEL`、`LLM_MODEL`
- **PaddleOCR**：`PADDLE_OCR_API_URL`、`PADDLE_OCR_TOKEN`
- **安全**：`SUPABASE_JWT_SECRET`、`OCR_CALLBACK_SECRET`
- **服务地址**：`PYTHON_SERVICE_URL`
- **PDF2ZH**：`PDF2ZH_API_URL`、`PDF2ZH_SERVICE`、`PDF2ZH_THREAD`
- **Celery**：`CELERY_BROKER_URL`、`CELERY_RESULT_BACKEND`
- **翻译限制**：`TRANSLATE_MAX_FILE_SIZE`、`TRANSLATE_MAX_PAGES`、`TRANSLATE_TASK_TIMEOUT`

#### `backend/.env.local`
- Supabase（含 `SUPABASE_ANON_KEY` 截断值）、R2、`DASHSCOPE_API_KEY`、`SUPABASE_JWT_SECRET`、`OCR_CALLBACK_SECRET`
- **代理**：`HTTP_PROXY`、`HTTPS_PROXY`
- **Database**：`DATABASE_URL`（明文密码）
- **LLM**：`LLM_PROVIDER`、`LLM_BASE_URL`、`LLM_API_KEY`、`LLM_MODEL`

---

### 1.3 各模块如何读取环境变量

| 模块 | 读取方式 | 配置来源 | 代码位置 |
|------|----------|----------|----------|
| **前端（Vite）** | `import.meta.env.VITE_*` | `loadEnv(mode, '.', '')` 从项目根加载 | `vite.config.ts` 第 6 行 |
| **后端（Next.js）** | `process.env.*` | Next.js 默认从 `backend/` 下加载 `.env`、`.env.local` | `backend/lib/supabase.ts`、`backend/lib/r2.ts` 等 |
| **Python 服务** | `os.getenv()` + `load_dotenv()` | `python_service/.env` → 根 `.env` → `backend/.env`，先 .env 再 .env.local | `python_service/config.py` 第 10–29 行 |
| **Docker 部署** | 由 docker-compose 注入 | 运行时从宿主机环境变量 `${VAR}` 注入，需在宿主机或 `.env` 中配置 | `docker-compose.yml` 第 18–80 行 |

**统一性说明**：前端用 `VITE_*`、后端用 `SUPABASE_*`/`R2_*` 等，命名和用途对应清晰。Python 的 `SUPABASE_KEY` 实际对应 `SUPABASE_SERVICE_ROLE_KEY`，存在命名不一致（见后文）。

---

## 二、当前环境隔离情况核查

### 2.1 开发 / 生产配置是否区分

- **结论**：项目**未**按「本地开发 / 测试 / 生产」拆分独立配置。
- 实际只有：
  - 通用主配置：`.env`、`backend/.env`
  - 本地覆盖：`.env.local`、`backend/.env.local`
- 未发现 `.env.development`、`.env.test`、`.env.production` 等按环境区分的文件。

### 2.2 本地开发默认使用的配置

- **前端**：Vite 的 `loadEnv(mode, '.', '')` 会根据 `mode`（如 development）优先加载 `.env.development`，但项目中没有该文件，所以会加载根目录 `.env`，再叠加 `.env.local`。
- **后端**：Next.js 会加载 `backend/.env`，再叠加 `backend/.env.local`。
- **Python**：`config.py` 按 `python_service/` → 根目录 → `backend/` 查找 `.env` 和 `.env.local`，本地通常使用根 `.env` 或 `backend/.env` 中的 Supabase/R2 配置。
- **风险**：当前所有环境（本地、Docker）都指向同一套 Supabase 和 R2。若 `.env` 中填的是生产环境，则本地开发会**直连生产数据库和存储**。

### 2.3 生产部署（Docker）的环境变量来源

- **来源**：`docker-compose.yml` 通过 `${VAR}` 从宿主机环境变量读取。
- **常见做法**：在宿主机创建 `.env`，或在 CI/CD / 平台（如 Vercel、Railway）中配置，启动时由 `docker-compose` 注入。
- **隔离情况**：docker-compose 本身不区分测试/生产；完全取决于宿主机上的环境变量或 `.env` 配置。若部署时使用生产环境变量，则容器内即生产；若使用测试环境变量，则为测试。目前没有通过文件名（如 `.env.production`）自动切换的机制。

---

## 三、现存问题与风险排查

### 3.1 高风险

| # | 问题描述 | 文件路径 | 影响 | 风险等级 |
|---|----------|----------|------|----------|
| 1 | **数据库连接串明文暴露**：`backend/.env.local` 中存在 `DATABASE_URL`，内含数据库密码，且可能被误提交 | `backend/.env.local` 第 27 行 | 密码泄露可导致数据库被直接访问 | **高** |
| 2 | **无 `.env.example`**：项目没有示例配置，部署时容易漏配或配错，且容易把真实 `.env` 当模板分享 | 项目根、backend、python_service 均无 | 新成员/部署难以知道需要哪些变量 | **高** |
| 3 | **`.env.local` 中 ANON_KEY 不完整**：根目录 `.env.local` 与 `backend/.env.local` 中的 `VITE_SUPABASE_ANON_KEY` / `SUPABASE_ANON_KEY` 为截断占位值 | `/.env.local` 第 5 行，`/backend/.env.local` 第 5 行 | 若 `.env.local` 覆盖 `.env`，前端/后端会因密钥无效而认证失败 | **高** |

### 3.2 中风险

| # | 问题描述 | 文件路径 | 影响 | 风险等级 |
|---|----------|----------|------|----------|
| 4 | **OCR/metadata 回调密钥未设时的漏洞**：`OCR_CALLBACK_SECRET` 未配置时，`/api/ocr/callback` 和 `/api/papers/[id]/metadata` 仍会放行请求 | `backend/app/api/ocr/callback/route.ts` 第 28 行；`backend/app/api/papers/[id]/metadata/route.ts` 第 99 行 | 外部可冒充 Python 服务写入 OCR 结果和元数据 | **中** |
| 5 | **ResetPassword 中 redirectTo 硬编码**：密码重置回调固定为 `http://localhost:3000/auth/update-password` | `pages/ResetPassword.tsx` 第 46 行 | 生产环境会跳回 localhost，用户无法完成重置 | **中** |
| 6 | **GEMINI_API_KEY 注入到前端**：`vite.config.ts` 将 `GEMINI_API_KEY` 暴露给前端 `process.env.API_KEY`、`process.env.GEMINI_API_KEY` | `vite.config.ts` 第 14–15 行 | 若在根目录 `.env` 中配置了真实 Gemini 密钥，会被打进前端 bundle | **中** |
| 7 | **Python 与 backend 的 Supabase 变量名不一致**：Python 使用 `SUPABASE_KEY`（内部指向 `SUPABASE_SERVICE_ROLE_KEY`） | `python_service/config.py` 第 33 行 | 维护者容易误解，配置文档需单独说明 | **中** |
| 8 | **pdf2zh 默认引擎与 docker-compose 不一致**：`config.py` 默认 `PDF2ZH_ENGINE=qwenmt`，docker-compose 默认 `PDF2ZH_ENGINE=openai` | `python_service/config.py` 第 44 行；`docker-compose.yml` 第 74 行 | 本地与 Docker 行为可能不同 | **中** |

### 3.3 低风险

| # | 问题描述 | 文件路径 | 影响 | 风险等级 |
|---|----------|----------|------|----------|
| 9 | **`.gitignore` 未显式列出根目录 `.env.local`**：根 `.env.local` 被 `*.local` 覆盖（第 14 行），但无单独 `.env.local` 条目 | `.gitignore` 第 14、17 行 | 若误解规则，可能误以为 `.env.local` 未忽略 | **低** |
| 10 | **后端 `next.config.mjs` 暴露敏感 env**：将 `SUPABASE_SERVICE_ROLE_KEY` 等写入 `env` 对象 | `backend/next.config.mjs` 第 11–15 行 | Next.js 的 `env` 主要供服务端使用，前端为独立 Vite 应用，不直接拿到这些变量；需确认无 Next 客户端代码引用 | **低** |
| 11 | **Docker 部署缺少 SUPABASE_JWT_SECRET**：docker-compose 未注入 `SUPABASE_JWT_SECRET` | `docker-compose.yml` | 中间件校验 JWT 需要该变量；未注入会导致 API 鉴权失败 | **低** |
| 12 | **Docker 部署缺少 OCR_CALLBACK_SECRET**：docker-compose 未注入 | `docker-compose.yml` | OCR/metadata 回调无法校验调用方 | **低** |

### 3.4 其他检查结果（未发现的问题）

- **硬编码密钥**：未在代码中发现 Supabase、R2、AI 等密钥的硬编码。
- **前端使用 service_role**：前端仅使用 `VITE_SUPABASE_ANON_KEY`，符合预期。
- **`.gitignore` 覆盖**：`.env`、`.env.*`、`backend/.env*`、`python_service/.env` 均已忽略，`.env` 和 `backend/.env.local` 等经 `git check-ignore` 确认被忽略。

---

## 四、当前配置与两套新环境的匹配情况

### 4.1 是否可直接适配「生产 + 测试」两套 Supabase + R2

**结论**：当前结构**不能**直接实现两套环境自动切换，但通过「不同 env 文件 + 部署配置」可以做到。

- 代码层面：所有 Supabase、R2 配置均来自环境变量，无硬编码，**具备按环境切换的基础**。
- 缺口：缺少按环境选择配置的机制（如 `.env.test` / `.env.production`）和明确的使用说明。

### 4.2 实现两套环境完全隔离需修改的内容

#### 核心文件

| 文件 | 修改内容 |
|------|----------|
| 根目录 | 新建 `.env.example`，列出所有 `VITE_*`、`SUPABASE_*`、`R2_*`、`LLM_*` 等变量及说明 |
| `backend/` | 新建 `backend/.env.example`，补充 `SUPABASE_JWT_SECRET`、`OCR_CALLBACK_SECRET`、`DATABASE_URL` 等 |
| `docker-compose.yml` | 补充 `SUPABASE_JWT_SECRET`、`OCR_CALLBACK_SECRET` 的注入 |
| `docker-compose.yml` 或部署脚本 | 支持通过 `--env-file .env.test` 或 `--env-file .env.production` 指定环境 |
| `pages/ResetPassword.tsx` 第 46 行 | 将 `redirectTo` 改为从 `import.meta.env.VITE_APP_URL` 等环境变量读取 |
| `vite.config.ts` 第 14–15 行 | 确认 GEMINI 用途；若未使用，移除相关 define，避免密钥泄露 |

#### 核心配置项

- **Supabase（生产 vs 测试）**：`SUPABASE_URL`、`SUPABASE_ANON_KEY`、`SUPABASE_SERVICE_ROLE_KEY`、`SUPABASE_JWT_SECRET`（两套不同值）
- **R2（生产 vs 测试）**：`R2_ACCOUNT_ID`、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY`、`R2_BUCKET_NAME`、`R2_PUBLIC_URL`（两套不同桶）
- **前端**：`VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY`、`VITE_API_BASE_URL`（建议增加 `VITE_APP_URL` 用于密码重置等）

#### 推荐目录结构示例

```
.env.example          # 变量模板，提交到 Git
.env.test             # 测试环境，不提交
.env.production       # 生产环境，不提交
backend/.env.example
backend/.env.test
backend/.env.production
```

部署时通过 `env_file` 或 CI 环境变量指定对应文件或值。

---

## 附录：代码遍历范围

本次检查覆盖的目录与核心文件如下：

### 目录

- `/` 项目根
- `/backend/` Next.js 后端
- `/python_service/` Python 翻译服务
- `/lib/` 前端公共库
- `/pages/` 页面组件
- `/components/` 组件
- `/docs/` 文档

### 核心文件

| 类别 | 文件 |
|------|------|
| 环境配置 | `.env`、`.env.local`、`backend/.env`、`backend/.env.local`、`.gitignore` |
| 前端 | `vite.config.ts`、`lib/supabase.ts`、`lib/api.ts`、`pages/ResetPassword.tsx` |
| 后端 | `next.config.mjs`、`backend/lib/supabase.ts`、`backend/lib/r2.ts`、`backend/lib/proxy.ts`、`backend/middleware.ts` |
| 后端 API | `backend/app/api/chat/route.ts`、`backend/app/api/upload/file/route.ts`、`backend/app/api/upload/sign/route.ts`、`backend/app/api/ocr/callback/route.ts`、`backend/app/api/papers/[id]/metadata/route.ts`、`backend/app/api/papers/[id]/translate/route.ts`、`backend/app/api/papers/[id]/translate/cancel/route.ts` |
| Python | `python_service/config.py`、`python_service/services/supabase_client.py`、`python_service/services/r2_storage.py`、`python_service/services/pdf2zh_next_config.py`、`python_service/celery_app.py`、`python_service/main.py` |
| 部署 | `Dockerfile`、`python_service/Dockerfile`、`docker-compose.yml` |

### 搜索方式

- `grep` 查找：`process.env`、`import.meta.env`、`os.getenv`、`load_dotenv`、`SUPABASE_`、`R2_`、`DASHSCOPE_`、`API_KEY`、`SECRET` 等
- 确认 `.gitignore` 对 `.env` 系列文件的忽略情况

---

*报告生成日期：基于当前工作区快照*
