# PaperViz 技术梳理与上线前排查文档

---

## （一）文档基础信息

| 项目 | 内容 |
|------|------|
| **文档版本** | v1.0 |
| **生成时间** | 2026-02-18 |
| **项目名称** | PaperViz |

**项目实际核心定位/功能（基于当前代码概括）**  
PaperViz 是一款面向科研人员的论文阅读 AI 辅助工具：用户可上传 PDF 论文、按项目/课题分类管理，在阅读器内进行原文/翻译 PDF 双语对照阅读、高亮与灵感便笺笔记，并基于论文全文与 AI 助手对话解读。翻译由 Python 服务（pdf2zh_next）异步生成并存入 Cloudflare R2，全文与元数据存于 Supabase。

**项目整体开发完成度（百分比估算）**  
约 **85%**。

- **已完全实现的核心功能模块**
  - **用户认证与资料**：Supabase Auth 登录/注册/改密/重置密码；前端通过 `supabase.auth.getSession()` 获取当前用户 ID，用于后续所有接口传参。
  - **课题/项目与论文列表**：项目 CRUD、论文列表按用户/项目/状态/是否含删除筛选、单篇论文详情与元数据/图表查询。
  - **文献上传与删除**：支持单文件 PDF 上传（预签名直传 R2 或后端代理上传）、R2 存储、数据库 `papers` 记录；软删除与永久删除（永久删除时同步删 R2 源文件与翻译 PDF、并删 DB 关联表）。
  - **PDF 阅读与双语翻译**：原文 PDF 与翻译 PDF 双栏展示、页码同步；翻译任务提交/轮询状态/取消，由 Python Celery + pdf2zh_next 异步生成翻译 PDF 并回写 `paper_translations` 与 R2。
  - **高亮与灵感便笺**：高亮按原文/翻译区（`source`）分别存储与展示；笔记 Tiptap JSON 持久化、按论文+用户拉取与更新/删除。
  - **AI 研读助手**：基于论文 `full_text`（或 `paper_metadata` 拼接）调用 DashScope 兼容 API 流式对话。
  - **文件存储与清理**：R2 上传/删除、后端删除论文时解析 `file_url` 删 R2 key；另有独立脚本 `cleanup-r2-and-db.js` 做 R2 与 DB 双端一致性清理（试运行/白名单/二次确认）。

- **已实现但功能不完整的模块**
  - **论文全文/OCR 与元数据**：`papers.full_text` 依赖 OCR 回调写入；当前上传流程中前端调用的是 Python 的 `parse_pdf`（实为发起翻译），未见独立 OCR 管道调用 `POST /api/ocr/callback`。元数据 POST 已实现（供 Python 写入章节/图表），需 `OCR_CALLBACK_SECRET`，实际由哪条 Python 流程调用需在部署时确认。
  - **权限校验**：后端所有接口使用 Supabase Service Role，未从请求头解析 JWT 校验「当前登录用户是否与 userId/资源所属一致」，仅依赖前端传入的 `userId` 或 URL 中的 id，存在越权风险（见风险章节）。

- **代码中无任何实现的空白功能点**  
  无单独「仅预留路由无逻辑」的接口；`POST /api/ocr/callback` 与 `POST /api/papers/[id]/metadata` 逻辑已实现，仅为服务端/回调使用。

---

## （二）项目全量技术栈与目录结构

### 1. 技术栈清单

| 分类 | 技术名称与版本 | 实际用途（白话） |
|------|----------------|------------------|
| **前端** | React 18.3、Vite 5.4、TypeScript 5.8、react-router-dom 6.22、react-pdf 10.3、pdf-lib 1.17、@tiptap/* 3.19、framer-motion 11、katex/react-katex、react-markdown/remark/rehype | 单页应用：路由、PDF 渲染、富文本笔记、公式与 Markdown 展示、动画 |
| **后端** | Next.js 14.2（App Router）、Node、@supabase/supabase-js 2.45、@aws-sdk/client-s3 3.540、openai 4.77、pg 8.18 | 提供 REST API、用 Supabase 服务角色写库、R2 预签名/上传/删除、调用 DashScope 兼容 LLM、可选 pg |
| **数据库** | Supabase（PostgreSQL） | 存用户配置、项目、论文、聊天、高亮、笔记、论文元数据/图表、翻译状态与结果等 |
| **本地/云存储** | Cloudflare R2（S3 兼容） | 存 PDF 原文与翻译结果 PDF；通过 R2_PUBLIC_URL 或默认端点做公开访问 |
| **第三方 API/依赖** | 阿里云 DashScope（LLM）、PDFMathTranslate-next 2.0（pdf2zh_next）、Supabase Auth | 对话模型；PDF 翻译引擎；用户登录注册与 JWT |
| **开发/构建** | Vite、Next.js build、Docker、pnpm/npm | 前端 dev/build、后端 build、容器化编排、依赖管理 |

### 2. 核心代码目录结构（作用说明）

| 路径 | 实际作用与核心内容 |
|------|---------------------|
| **根目录** | 前端 Vite 项目入口、`package.json`、`vite.config.ts`、根级 `.env`（若存在）、`docker-compose.yml` 编排后端+Python+Redis |
| **`/backend`** | Next.js 后端：API 路由、R2/Supabase 封装、脚本 |
| **`/backend/app/api/*`** | **接口与文件操作**：papers、projects、notes、highlights、chat、upload/file、upload/sign、ocr/callback、papers/[id]、papers/[id]/translate、translate/cancel、metadata |
| **`/backend/lib/supabase.ts`** | 创建 Supabase 客户端（含 Service Role 的 createSupabaseAdmin，用于后端绕 RLS 写库） |
| **`/backend/lib/r2.ts`** | **文件存储**：R2 客户端、预签名 URL、生成 key（`papers/{userId}/{timestamp}_{filename}`）、deleteFile |
| **`/backend/scripts/cleanup-r2-and-db.js`** | **存储与 DB 一致性**：遍历 R2 与 papers/paper_translations，生成待删清单，支持先删关联表→papers→R2 及孤立 R2 清理，dryRun+白名单+确认词 |
| **`/components`** | 前端通用与阅读器组件（Logo、Icon、Skeleton、读者面板、PDFViewer、笔记/翻译/助手/视界等） |
| **`/lib/api.ts`** | 前端统一 API 封装（论文/项目/上传/元数据/翻译/聊天/高亮/笔记），`VITE_API_BASE_URL` 指向后端 |
| **`/lib/supabase.ts`** | 前端 Supabase 客户端（`VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY`），用于登录态与 RLS |
| **`/pages`** | 页面：Dashboard、Reader、Login、Register、ResetPassword、auth/UpdatePassword |
| **`/supabase`** | **数据库**：schema.sql 全量表结构+RLS+触发器，migrations 下 001–009 增量迁移（paper_translations、highlights.source、status 约束等） |
| **`/python_service`** | 翻译与任务队列服务 |
| **`/python_service/main.py`** | FastAPI：/health、POST /translate、GET /translate/status/{paper_id}、POST /translate/cancel、POST /parse_pdf（兼容）、限流 slowapi |
| **`/python_service/tasks/translate.py`** | Celery 任务：从 R2/URL 下载 PDF→校验大小与页数→pdf2zh_next 异步流式翻译→上传翻译 PDF 到 R2→更新 Supabase paper_translations |
| **`/python_service/services/r2_storage.py`** | Python 端 R2：download_pdf（URL/公网 R2/S3 API）、upload_pdf，返回公网 URL |
| **`/python_service/services/supabase_client.py`** | 与 Supabase 交互：get_translation、upsert_translation、mark_failed、mark_cancelled |
| **`/python_service/config.py`** | 环境变量：Supabase、R2、Celery、pdf2zh 引擎、翻译大小/页数/超时、DASHSCOPE_API_KEY |

### 3. 项目运行逻辑（大白话）

1. **用户打开应用**：前端从 Supabase 取登录态（session），得到当前用户 ID。
2. **上传论文**：用户选 PDF → 前端要么走「预签名」：调后端 `/api/upload/sign` 拿上传 URL 和 fileId，浏览器直传 R2，再调 `updatePaper` 更新标题等；要么走「代理上传」：FormData 发到 `/api/upload/file`，后端直接写 R2 并插入 `papers`，再前端把状态改为 processing 并可选触发 Python `parse_pdf`（当前即发起翻译）。
3. **OCR/全文**：若存在独立 OCR 流程，会回调 `POST /api/ocr/callback` 写入 `papers.full_text` 与 status；否则全文可能为空，AI 对话会尝试用 `paper_metadata` 拼接。
4. **翻译**：用户点「翻译」→ 前端 POST `/api/papers/[id]/translate` → Next 转调 Python `/translate` → Celery 任务下载 PDF、pdf2zh_next 翻译、上传翻译 PDF 到 R2、更新 `paper_translations`；前端轮询 GET 同路径取状态与 `translated_pdf_url`。
5. **阅读与标注**：Reader 页根据 paperId 拉论文详情与 file_url/翻译 URL，展示双 PDF；高亮/笔记按 paperId+userId 读写 `/api/highlights`、`/api/notes`，高亮带 `source`（original/translated）。
6. **AI 对话**：前端 POST `/api/chat` 带 paperId 与问题；后端从 `papers.full_text` 或 `paper_metadata` 取正文，拼系统提示后调 DashScope 流式返回。
7. **删除论文**：软删除只更新 `papers.deleted_at`；永久删除先查 file_url 解析 R2 key 删文件，再删 papers 行（DB 级联会删关联表）；翻译 PDF 的 R2 key 在 cleanup 脚本中有单独逻辑，接口永久删除目前只删「源 PDF」对应 key。

---

## （三）核心功能模块实际实现详情

### 模块 1：登录注册与用户

1. **核心实现功能**：Supabase Auth 邮箱密码登录、注册、修改密码、重置密码（邮件链接）；前端用 `supabase.auth.getSession()` / `getUser()` 取当前用户 id，存于 state 并作为请求参数传给后端。
2. **核心代码逻辑**：Login/Register/UpdatePassword/ResetPassword 调 Supabase 对应方法；Dashboard/Reader 在 useEffect 里取 session 设 `currentUserId`，所有 API 调用带此 userId（或 query/body）。
3. **功能实现限制**：无角色/权限体系；后端不校验 JWT，仅信任前端传入的 userId。
4. **已知代码问题**：无。

### 模块 2：课题/项目与论文列表

1. **核心实现功能**：项目列表 GET（按 userId）、项目创建/更新/删除；论文列表 GET（userId、projectId、status、includeDeleted）、单篇 GET（可选 includeMetadata）、论文 PATCH、论文 POST（手动创建记录）。
2. **核心代码逻辑**：后端用 createSupabaseAdmin() 查/改 Supabase；列表默认过滤 `deleted_at is null`；项目删除时仅删 project，论文的 project_id 可被置空（依赖外键 ON DELETE SET NULL）。
3. **功能实现限制**：项目 PATCH/DELETE 若前端不传 `userId`，后端不会强制校验 user_id，存在越权可能；论文 GET/PATCH/DELETE 未校验「请求者是否为该 paper 的 user_id」。
4. **已知代码问题**：无。

### 模块 3：文献上传与删除

1. **核心实现功能**：  
   - 上传：预签名路径 `papers/{userId}/{timestamp}_{sanitizedFilename}`，或代理上传同 key；插入 papers（status=uploading），代理上传后前端把 status 改为 processing 并可选触发 Python parse_pdf。  
   - 删除：软删除仅更新 `deleted_at`；永久删除时根据 `file_url` 解析出 `papers/` 后的 key 调 `deleteFile(key)` 删 R2，再删 papers 行（关联表由 DB 级联删除）。  
   - 翻译 PDF 的 R2 路径为 `papers/{paperId}/translated_{mode}.pdf`，接口永久删除时**未**删该 key，仅 cleanup 脚本会一并删。
2. **核心代码逻辑**：上传校验 PDF 类型、50MB 限制（后端代理）；projectId 校验 UUID 才写入；删除时 R2 解析失败只打日志不阻断删库。
3. **功能实现限制**：单文件 50MB；同用户同文件名会生成不同 key（时间戳）；永久删除不删翻译 PDF，需靠脚本或后续补逻辑。
4. **已知代码问题**：无。

### 模块 4：PDF 阅读与双语翻译

1. **核心实现功能**：Reader 双栏展示原文 PDF 与翻译 PDF，页码同步；翻译：POST 提交任务（mode mono/dual），GET 轮询状态与 translated_pdf_url；取消 POST `/api/papers/[id]/translate/cancel`；Python 侧限流 5 次/分钟、Celery 重试 2 次、软超时 30 分钟。
2. **核心代码逻辑**：Next 层只做转发与查 paper_translations；Python 创建/更新 paper_translations、下发 Celery 任务；Worker 下载 PDF→校验（大小≤50MB、页数≤100）→pdf2zh_next 流式翻译→上传 R2→写回 completed 与 URL。
3. **功能实现限制**：翻译 PDF 最大 50MB、100 页；未对「当前用户是否拥有该 paper」做校验。
4. **已知代码问题**：无。

### 模块 5：高亮与灵感便笺

1. **核心实现功能**：高亮按 paperId+userId 拉取，支持 source=original|translated；创建高亮 POST（position_data、content、color、annotation、source）；删除 DELETE；笔记按 paperId+userId 拉取、POST 创建、PATCH 更新内容、DELETE 删除。
2. **核心代码逻辑**：后端用 admin 客户端按条件查/插/改/删；projects/notes/highlights 的更新与删除在传了 userId 时会带 `.eq('user_id', userId)`，否则只按 id 操作，存在越权可能。
3. **功能实现限制**：高亮无 PATCH 接口（只能删后重建）；笔记 content 必填。
4. **已知代码问题**：无。

### 模块 6：AI 研读助手

1. **核心实现功能**：POST /api/chat 传 question、paperId、可选 history；后端取 papers.full_text，若空则用 paper_metadata 按 sort_order 拼接；调用 DashScope 兼容 API 流式返回。
2. **核心代码逻辑**：无 full_text 且非 ready 时返回 400「论文文本尚未就绪」；流式用 ReadableStream 发 SSE 格式。
3. **功能实现限制**：未校验请求者是否为该 paper 所属用户；依赖 full_text 或 metadata 已写入。
4. **已知代码问题**：无。

### 模块 7：文件存储与清理脚本

1. **核心实现功能**：R2 上传/删除（见上）；cleanup 脚本：列出 R2 全部 key、papers 与 paper_translations 的 URL→解析 key，生成「待删论文（DB+R2 源+翻译 PDF）」与「孤立 R2 key」；dryRun 仅打清单，真实删除需改 dryRun 并输入确认词；白名单 paper id 与 R2 key 不删。
2. **核心代码逻辑**：删除顺序：关联表（paper_translations、paper_metadata、paper_figures、chats、highlights、notes）→papers→R2（源+翻译 key）。
3. **功能实现限制**：脚本需在 backend 目录、配置好 .env；默认 dryRun=true。
4. **已知代码问题**：无。

---

## （四）后端接口全量清单（基于代码真实实现）

以下为已实现且被使用的接口；**是否做用户权限校验** 指「是否在后端用 JWT 或 session 校验请求者是否为数据所有者」——当前全部为**否**或**部分**（仅当前端传 userId 时部分接口在 WHERE 中带 user_id）。

| 接口名称 | 请求方式 | 接口路径 | 核心入参（必填/可选） | 核心出参 | 是否做用户权限校验 | 接口实际作用 |
|----------|----------|----------|------------------------|----------|--------------------|--------------|
| 论文列表 | GET | /api/papers | userId（必）, projectId, status, includeDeleted | { papers } | 否（仅按 userId 查） | 查当前用户论文列表，默认排除已软删 |
| 创建论文记录 | POST | /api/papers | userId, filename（必）, fileUrl, status, title, authors, year, projectId | { paper } | 否 | 手动插入一条 papers 记录 |
| 论文详情 | GET | /api/papers/[id] | includeMetadata | { paper, metadata?, figures? } | 否 | 单篇详情，可选带元数据与图表 |
| 更新论文 | PATCH | /api/papers/[id] | title, authors, year, status, progress, project_id, full_text, deleted_at | { paper } | 否 | 更新论文字段白名单 |
| 删除论文 | DELETE | /api/papers/[id] | permanent（query） | { success, message } | 否 | 软删或永久删（永久删会删 R2 源 PDF） |
| 提交翻译 | POST | /api/papers/[id]/translate | body: { mode } | { success, message, status, task_id? } | 否 | 提交/返回已有翻译任务 |
| 翻译状态与结果 | GET | /api/papers/[id]/translate | - | status, progress, translated_pdf_url 等 | 否 | 轮询翻译进度与结果 URL |
| 取消翻译 | POST | /api/papers/[id]/translate/cancel | - | { success, message } | 否 | 取消进行中的翻译任务 |
| 论文元数据 GET | GET | /api/papers/[id]/metadata | sections, summaryOnly | { metadata, figures, totalSections, totalFigures } | 否 | 查章节/图表元数据 |
| 论文元数据 POST | POST | /api/papers/[id]/metadata | Authorization: Bearer OCR_CALLBACK_SECRET, body: { sections, figures } | { success, sectionsCount, figuresCount } | 部分（回调密钥） | 供 Python/OCR 写入章节与图表 |
| 预签名上传 | POST | /api/upload/sign | filename, contentType, userId（必）, projectId | { uploadUrl, publicUrl, fileId } | 否 | 生成 R2 预签名 URL 并插入 papers |
| 代理上传 | POST | /api/upload/file | FormData: file, userId（必）, projectId | { paper, publicUrl, fileId } | 否 | 服务端代传 R2 并插入 papers |
| 项目列表 | GET | /api/projects | userId（必） | { projects } | 否 | 按用户查项目 |
| 创建项目 | POST | /api/projects | userId, title（必）, subtitle, color | { project } | 否 | 新建项目 |
| 更新项目 | PATCH | /api/projects/[id] | body: title, subtitle, color; body.userId 可选 | { project } | 部分（有 userId 时带 user_id 条件） | 更新项目信息 |
| 删除项目 | DELETE | /api/projects/[id] | userId（query 可选） | { success } | 部分（同上） | 删除项目 |
| 笔记列表 | GET | /api/notes | paperId, userId（必） | { notes } | 否 | 按论文+用户查笔记 |
| 创建笔记 | POST | /api/notes | userId, paperId, content（必）, format | { note } | 否 | 新建笔记 |
| 更新笔记 | PATCH | /api/notes/[id] | content（必）, userId 可选 | { note } | 部分（有 userId 时带 user_id） | 更新笔记内容 |
| 删除笔记 | DELETE | /api/notes/[id] | userId（query 可选） | { success } | 部分（同上） | 删除笔记 |
| 高亮列表 | GET | /api/highlights | paperId, userId（必）, source 可选 | { highlights } | 否 | 按论文+用户查高亮，可筛 source |
| 创建高亮 | POST | /api/highlights | userId, paperId, positionData（必）, content, color, annotation, source | { highlight } | 否 | 新建高亮 |
| 删除高亮 | DELETE | /api/highlights/[id] | userId（query 可选） | { success } | 部分（有 userId 时带 user_id） | 删除高亮 |
| AI 对话 | POST | /api/chat | question, paperId（必）, history | 流式 SSE | 否 | 基于论文全文与 LLM 流式对话 |
| OCR 回调 | POST | /api/ocr/callback | Authorization: Bearer OCR_CALLBACK_SECRET, paperId, success, text?, error? | { success, message? } | 部分（回调密钥） | 写入 full_text、status（ready/failed） |

**仅预留路由但未实现业务逻辑的接口**  
无。上述接口均有实现。

---

## （五）数据库实际设计详情

### 1. 全量表清单（用途白话）

| 表名 | 实际用途 |
|------|----------|
| profiles | 用户配置，关联 auth.users，存 usage_limit、is_pro、display_name、avatar_url |
| projects | 课题/项目，归属用户，标题、副标题、颜色 |
| papers | 论文主表：file_url、filename、title、full_text、status、作者/年份、progress、deleted_at、project_id、user_id |
| chats | 单篇论文下的 AI 对话记录（role、content） |
| highlights | 高亮标注，含 position_data、content、annotation、color、source（original/translated） |
| paper_metadata | 论文章节结构化数据（section_type、content、page_start/end、token_count、summary、keywords） |
| paper_figures | 论文图表索引（figure_type、caption、description、page_number、position_data） |
| notes | 灵感便笺，Tiptap JSON 等格式，按论文+用户 |
| paper_translations | 翻译任务与结果：状态、进度、celery_task_id、translated_pdf_url、translation_mode、translate_engine 等 |

### 2. 分表详细设计（字段表）

**profiles**

| 字段名 | 字段类型 | 是否必填 | 主键/索引 | 字段实际用途 | 默认值 |
|--------|----------|----------|-----------|--------------|--------|
| id | UUID | 是 | 主键，关联 auth.users | 用户 id | - |
| usage_limit | INTEGER | 是 | - | 使用次数限制 | 20 |
| is_pro | BOOLEAN | 是 | - | 是否专业版 | false |
| display_name | TEXT | 否 | - | 显示名 | - |
| avatar_url | TEXT | 否 | - | 头像 URL | - |
| created_at | TIMESTAMPTZ | 是 | - | 创建时间 | NOW() |
| updated_at | TIMESTAMPTZ | 是 | - | 更新时间 | NOW() |

**projects**

| 字段名 | 字段类型 | 是否必填 | 主键/索引 | 字段实际用途 | 默认值 |
|--------|----------|----------|-----------|--------------|--------|
| id | UUID | 是 | 主键 | 项目 id | uuid_generate_v4() |
| user_id | UUID | 是 | 外键 profiles(id), idx | 所属用户 | - |
| title | TEXT | 是 | - | 标题 | - |
| subtitle | TEXT | 否 | - | 副标题 | - |
| color | TEXT | 是 | - | 颜色 | '#782F2F' |
| created_at | TIMESTAMPTZ | 是 | - | 创建时间 | NOW() |
| updated_at | TIMESTAMPTZ | 是 | - | 更新时间 | NOW() |

**papers**

| 字段名 | 字段类型 | 是否必填 | 主键/索引 | 字段实际用途 | 默认值 |
|--------|----------|----------|-----------|--------------|--------|
| id | UUID | 是 | 主键 | 论文 id | uuid_generate_v4() |
| project_id | UUID | 否 | 外键 projects(id) SET NULL, idx | 所属项目 | - |
| user_id | UUID | 是 | 外键 profiles(id) CASCADE, idx | 所属用户 | - |
| file_url | TEXT | 是 | - | 原文 PDF 公网 URL | - |
| filename | TEXT | 是 | - | 原始文件名 | - |
| title | TEXT | 否 | - | 用户标题 | - |
| full_text | TEXT | 否 | - | OCR 全文 | - |
| status | paper_status | 是 | idx | uploading/processing/ready/failed | 'uploading' |
| authors | TEXT | 否 | - | 作者 | - |
| year | INTEGER | 否 | - | 年份 | - |
| progress | INTEGER | 是 | - | 阅读进度等 | 0 |
| deleted_at | TIMESTAMPTZ | 否 | - | 软删除时间 | - |
| created_at | TIMESTAMPTZ | 是 | - | 创建时间 | NOW() |
| updated_at | TIMESTAMPTZ | 是 | - | 更新时间 | NOW() |

**chats**

| 字段名 | 字段类型 | 是否必填 | 主键/索引 | 字段实际用途 | 默认值 |
|--------|----------|----------|-----------|--------------|--------|
| id | UUID | 是 | 主键 | 聊天记录 id | uuid_generate_v4() |
| paper_id | UUID | 是 | 外键 papers CASCADE, idx | 论文 | - |
| user_id | UUID | 是 | 外键 profiles CASCADE, idx | 用户 | - |
| role | TEXT | 是 | CHECK user/assistant | 角色 | - |
| content | TEXT | 是 | - | 内容 | - |
| created_at | TIMESTAMPTZ | 是 | idx | 创建时间 | NOW() |

**highlights**

| 字段名 | 字段类型 | 是否必填 | 主键/索引 | 字段实际用途 | 默认值 |
|--------|----------|----------|-----------|--------------|--------|
| id | UUID | 是 | 主键 | 高亮 id | uuid_generate_v4() |
| paper_id | UUID | 是 | 外键 papers CASCADE, idx | 论文 | - |
| user_id | UUID | 是 | 外键 profiles CASCADE, idx | 用户 | - |
| position_data | JSONB | 是 | - | 坐标数据 | - |
| content | TEXT | 否 | - | 高亮文本 | - |
| annotation | TEXT | 否 | - | 注释 | - |
| color | TEXT | 是 | - | 颜色 | '#FFEB3B' |
| source | TEXT | 是 | CHECK original/translated, idx | 原文/翻译区 | 'original' |
| created_at | TIMESTAMPTZ | 是 | - | 创建时间 | NOW() |
| updated_at | TIMESTAMPTZ | 是 | - | 更新时间 | NOW() |

**paper_metadata**

| 字段名 | 字段类型 | 是否必填 | 主键/索引 | 字段实际用途 | 默认值 |
|--------|----------|----------|-----------|--------------|--------|
| id | UUID | 是 | 主键 | 主键 | uuid_generate_v4() |
| paper_id | UUID | 是 | 外键 papers CASCADE, idx | 论文 | - |
| section_type | TEXT | 是 | idx | 章节类型 | - |
| section_title | TEXT | 否 | - | 章节标题 | - |
| content | TEXT | 是 | - | 章节内容 | - |
| page_start | INTEGER | 否 | - | 起始页 | - |
| page_end | INTEGER | 否 | - | 结束页 | - |
| sort_order | INTEGER | 是 | - | 排序 | 0 |
| token_count | INTEGER | 否 | - | token 估算 | - |
| summary | TEXT | 否 | - | 摘要 | - |
| keywords | JSONB | 否 | - | 关键词 | - |
| created_at | TIMESTAMPTZ | 是 | - | 创建时间 | NOW() |

**paper_figures**

| 字段名 | 字段类型 | 是否必填 | 主键/索引 | 字段实际用途 | 默认值 |
|--------|----------|----------|-----------|--------------|--------|
| id | UUID | 是 | 主键 | 主键 | uuid_generate_v4() |
| paper_id | UUID | 是 | 外键 papers CASCADE, idx | 论文 | - |
| figure_type | TEXT | 是 | idx | figure/table/equation | - |
| caption | TEXT | 否 | - | 标题 | - |
| description | TEXT | 否 | - | 描述 | - |
| page_number | INTEGER | 否 | - | 页码 | - |
| position_data | JSONB | 否 | - | 位置 | - |
| sort_order | INTEGER | 是 | - | 排序 | 0 |
| created_at | TIMESTAMPTZ | 是 | - | 创建时间 | NOW() |

**notes**

| 字段名 | 字段类型 | 是否必填 | 主键/索引 | 字段实际用途 | 默认值 |
|--------|----------|----------|-----------|--------------|--------|
| id | UUID | 是 | 主键 | 笔记 id | uuid_generate_v4() |
| paper_id | UUID | 是 | 外键 papers CASCADE, idx | 论文 | - |
| user_id | UUID | 是 | 外键 profiles CASCADE, idx | 用户 | - |
| content | TEXT | 是 | - | 内容 JSON/HTML | - |
| format | TEXT | 是 | - | tiptap_json/html/plain | 'tiptap_json' |
| created_at | TIMESTAMPTZ | 是 | - | 创建时间 | NOW() |
| updated_at | TIMESTAMPTZ | 是 | - | 更新时间 | NOW() |

**paper_translations**

| 字段名 | 字段类型 | 是否必填 | 主键/索引 | 字段实际用途 | 默认值 |
|--------|----------|----------|-----------|--------------|--------|
| id | UUID | 是 | 主键 | 主键 | uuid_generate_v4() |
| paper_id | UUID | 是 | 外键 papers CASCADE, unique idx | 论文 | - |
| status | VARCHAR(50) | 是 | CHECK 多种状态, idx | 任务状态 | - |
| translation_mode | VARCHAR(20) | 否 | - | mono/dual | 'dual' |
| celery_task_id | VARCHAR(255) | 否 | idx | Celery 任务 id | - |
| progress_percent | INTEGER | 否 | - | 0–100 | 0 |
| progress_current | INTEGER | 否 | - | 当前页/步 | 0 |
| progress_total | INTEGER | 否 | - | 总页/步 | 0 |
| translated_pdf_url | TEXT | 否 | - | 翻译 PDF URL | - |
| immersive_pdf_url | TEXT | 否 | - | 兼容字段 | '' |
| translate_engine | VARCHAR(50) | 否 | - | pdf2zh | 'pdf2zh' |
| retry_count | INTEGER | 否 | - | 重试次数 | 0 |
| started_at | TIMESTAMPTZ | 否 | - | 开始时间 | - |
| completed_at | TIMESTAMPTZ | 否 | - | 完成时间 | - |
| error_message | TEXT | 否 | - | 错误信息 | - |
| 其他 | 若干 v1/v3 字段（paragraphs、markdown_*、source_* 等） | - | - | 旧版/扩展 | - |

### 3. 表关联关系（白话）

- **profiles** 与 **auth.users**：profiles.id = auth.users.id，一对一；删用户会级联删 profile。
- **projects**：user_id → profiles(id)，一个用户多个项目；删用户会级联删项目。
- **papers**：user_id → profiles(id)，project_id → projects(id)（可空）；删用户删论文，删项目时论文的 project_id 置空。
- **chats / highlights / notes**：paper_id → papers(id)，user_id → profiles(id)；删论文会级联删这三类。
- **paper_metadata / paper_figures**：paper_id → papers(id)；删论文级联删。
- **paper_translations**：paper_id → papers(id)，一对一（unique）；删论文级联删。

### 4. 数据库操作逻辑要点

- **新增**：papers 在上传时插入；paper_translations 在 Python 提交任务时 upsert；notes/highlights 由前端触发插入。
- **删除**：papers 永久删除时仅删 papers 行，依赖 DB 外键 ON DELETE CASCADE 删 chats、highlights、notes、paper_metadata、paper_figures、paper_translations；**后端接口未显式删 paper_translations 的 translated_pdf_url 对应 R2 对象**，cleanup 脚本会删。
- **批量/关联**：cleanup 脚本中按 paper 先删关联表再删 papers 再删 R2；接口层永久删除只删 papers 行与源 PDF 的 R2 key。

---

## （六）文件存储与操作核心实现

### 1. 存储方式

- **PDF 原文**：Cloudflare R2；key 规则 `papers/{userId}/{timestamp}_{sanitizedFilename}`；公网访问用 `R2_PUBLIC_URL` 或默认 R2 端点。
- **翻译 PDF**：同一 R2 桶；key `papers/{paperId}/translated_{mode}.pdf`；URL 存于 paper_translations.translated_pdf_url。
- **笔记/高亮**：仅数据库（notes.content、highlights.position_data 等），无单独文件存储。
- **可视化图片等**：paper_figures 表有 image_url 等字段，当前迁移有定义，具体写入逻辑在 Python/OCR 侧（若启用）。

### 2. 上传逻辑

- **前端**：类型校验（仅 PDF）、大小（代理上传时后端 50MB）；预签名流程：POST /api/upload/sign → 浏览器 PUT 到 uploadUrl；代理流程：FormData POST /api/upload/file。
- **后端**：contentType 仅允许 application/pdf；fileKey = `papers/${userId}/${Date.now()}_${sanitizedFilename}`；代理上传时 Buffer 写入 R2，再插入 papers（file_url=publicUrl, status=uploading）；projectId 非合法 UUID 则不写。
- **命名规则**：同一用户同文件名多次上传会得到不同 key（时间戳），无重名覆盖。

### 3. 删除逻辑

- **触发**：前端调用 DELETE /api/papers/[id]?permanent=true 或 false。
- **软删除**：仅更新 papers.deleted_at；不删 R2、不删关联表。
- **永久删除**：  
  - 先查 papers.file_url，解析 `papers/` 之后为 R2 key，调用 deleteFile(key) 删 R2；解析失败只打日志，继续删库。  
  - 再 supabase.from('papers').delete().eq('id', paperId)；DB 级联删 paper_translations、paper_metadata、paper_figures、chats、highlights、notes。  
  - **当前接口未删** `papers/{paperId}/translated_*.pdf`，即翻译 PDF 仍会留在 R2。
- **关联数据**：依赖数据库 CASCADE 同步删除；R2 上翻译 PDF 需脚本或后续接口补删。

### 4. 其他操作

- 文件重命名、移动、关联课题：无单独「重命名/移动」文件接口；关联课题通过 PATCH papers 的 project_id 实现。  
- 其他：无。

### 5. 存储/操作限制

- 单文件 50MB（后端代理与 Python 翻译校验一致）；仅 PDF；页数≤100（翻译任务）。
- 存储路径固定为 `papers/...`；无单用户/全局数量限制（未在代码中查）。
- 重名：不同 key，无覆盖风险。

---

## （七）第三方服务/云资源集成详情

| 服务/资源名称 | 核心实际用途 | 集成完成度 | 配置管理方式 | 密钥/凭证管理 | 调用限流/异常处理 |
|---------------|--------------|------------|--------------|---------------|-------------------|
| Supabase（Auth + PostgreSQL） | 用户登录、数据库、RLS | 完全 | .env（SUPABASE_URL、ANON_KEY、SERVICE_ROLE_KEY） | 环境变量，未发现硬编码；.env 已在 .gitignore | 后端用 try/catch；RLS 对 anon 生效，Service Role 绕过 |
| Cloudflare R2 | PDF 存储、预签名、删除 | 完全 | .env（R2_ACCOUNT_ID、ACCESS_KEY_ID、SECRET_ACCESS_KEY、BUCKET_NAME、R2_PUBLIC_URL） | 环境变量 | 有 try/catch；删除失败不阻断删库 |
| 阿里云 DashScope（LLM） | AI 对话 | 完全 | .env（LLM_API_KEY / DASHSCOPE_API_KEY、LLM_BASE_URL、LLM_MODEL） | 环境变量 | 流式有 start 内 try/catch |
| PDFMathTranslate-next（pdf2zh_next） | PDF 翻译 | 完全 | Python 环境变量（DASHSCOPE_API_KEY、PDF2ZH_ENGINE、LLM_TRANSLATE_MODEL 等） | 环境变量 | Celery 重试、SoftTimeLimitExceeded、mark_failed |
| Redis | Celery Broker + Result Backend | 完全 | docker-compose / .env（CELERY_BROKER_URL、CELERY_RESULT_BACKEND） | 环境变量 | - |
| OCR 回调 / 元数据写入 | 回调密钥 | 部分（接口已有，调用方待确认） | OCR_CALLBACK_SECRET | 环境变量，Bearer 校验 | 有 401 校验 |

**仅在代码中预留但未实际调用的服务**  
无单独列出；OCR 回调与元数据 POST 已实现，调用方为 Python/OCR 管道，需在部署环境确认是否启用。

---

## （八）环境配置与运行相关详情

### 1. 本地开发环境配置

- **要求**：Node.js（建议 18+）、pnpm/npm、Python 3.x（翻译服务）、Redis（Celery）。
- **前端**：根目录 `VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY`、`VITE_API_BASE_URL`（默认 http://localhost:3001）、可选 `VITE_PYTHON_SERVICE_URL`（默认 http://localhost:8000）、`GEMINI_API_KEY`（vite 中有 define，若未用可忽略）。
- **后端**：backend 目录下 .env：SUPABASE_*、R2_*、可选 LLM_*、PYTHON_SERVICE_URL、OCR_CALLBACK_SECRET、HTTPS_PROXY 等。
- **Python**：python_service 或项目根 .env：SUPABASE_*、R2_*、CELERY_*、DASHSCOPE_API_KEY、PDF2ZH_ENGINE、TRANSLATE_MAX_* 等。

### 2. 环境隔离情况

**未做环境隔离**：未在代码中区分「开发/测试/正式」多套配置；各环境若共用同一 Supabase 项目与 R2 桶，则数据与资源共用。建议上线前用不同 Supabase 项目与 R2 桶（或前缀）区分环境。

### 3. 项目运行/启动步骤（可直接执行）

```bash
# 1. 克隆
git clone <repo> && cd paperviz

# 2. 前端依赖
pnpm install   # 或 npm i

# 3. 后端依赖
cd backend && pnpm install && cd ..

# 4. 环境配置（按需复制并填值）
# 前端：根目录 .env（VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, VITE_API_BASE_URL）
# 后端：backend/.env（SUPABASE_*, R2_*, LLM_*, PYTHON_SERVICE_URL 等）
# Python：python_service/.env 或根 .env（SUPABASE_*, R2_*, CELERY_*, DASHSCOPE_API_KEY 等）

# 5. 数据库（Supabase 云端已存在则跳过；本地若用 Supabase CLI 则 supabase start）
# 迁移在 Supabase Dashboard SQL Editor 中按 001–009 顺序执行，或使用 schema.sql 初始化

# 6. Redis（翻译服务需要）
# 本地：redis-server 或 docker run -d -p 6379:6379 redis:7-alpine

# 7. 启动后端
cd backend && pnpm dev   # 默认 3001

# 8. 启动 Python 服务（另开终端）
cd python_service && pip install -r requirements.txt && celery -A celery_app worker -l info & uvicorn main:app --host 0.0.0.0 --port 8000

# 9. 启动前端（另开终端，项目根目录）
pnpm dev   # 默认 3000
```

### 4. 依赖包管理

- 前端/后端 package.json 使用 ^ 范围，未锁到精确版本；Python requirements.txt 部分带版本下限。
- 未在文档中做 npm audit / pip 安全扫描；**建议上线前**运行 `npm audit`、`pip check` 等做一次依赖检查。

---

## （九）上线前全维度风险排查

### 1. 安全风险（重点）

| 排查项 | 结论 | 具体表现与影响 |
|--------|------|----------------|
| 用户权限校验 | **有风险** | 后端全部使用 Service Role，**未从请求头解析 JWT 或 session**，不校验「当前用户是否为该资源所有者」。任意人获知他人 userId 或 paperId 即可通过改参访问/修改/删除其论文、项目、笔记、高亮，或触发其论文翻译、对话。 |
| 密钥/凭证安全 | **低风险** | 未发现硬编码密钥；R2、Supabase、DashScope、OCR_CALLBACK_SECRET 均从环境变量读取。.gitignore 已包含 .env、.env.*、backend/.env*、python_service/.env，**需确认从未误提交过 .env 文件**。 |
| 数据传输安全 | **低风险** | 接口未做请求体加密（依赖 HTTPS 部署）；用户密码由 Supabase Auth 处理（非明文存储）。若生产走 HTTPS，则传输安全依赖 TLS。 |
| 防攻击 | **部分风险** | 未在代码中显式防 SQL 注入（Supabase 客户端参数化查询，一般安全）；未做 XSS 过滤（前端需确保富文本/ Markdown 渲染做转义或受控）；上传仅允许 PDF 与 50MB，有类型与大小校验，但未做恶意 PDF 扫描。 |
| 其他安全 | **低风险** | 敏感数据（如 full_text）通过接口返回时未做「仅资源所属用户可读」的二次校验；若越权被利用，可读他人论文内容与对话。 |

### 2. 数据一致性风险（重点）

| 排查项 | 结论 | 具体表现与影响 |
|--------|------|----------------|
| 文件与数据库 | **有风险** | ① 上传时若 R2 成功但 DB 插入失败，会出现 R2 有文件、DB 无记录（孤立对象）；② 永久删除时若 R2 删除失败仅打日志，DB 已删，会出现 DB 无记录但 R2 仍有文件；③ 翻译 PDF 在永久删除论文时未删，R2 会留 `papers/{id}/translated_*.pdf`，与「该论文已删除」不一致。 |
| 关联数据同步 | **无风险** | 删 papers 依赖 CASCADE 删 chats、highlights、notes、paper_metadata、paper_figures、paper_translations；删 project 仅 SET NULL project_id，不删论文。逻辑一致。 |
| 操作原子性 | **有风险** | 上传：先 R2 再 DB，若 DB 失败无回滚 R2；删除：先 R2 再 DB，R2 失败不阻断 DB，无补偿。无事务或补偿逻辑，存在脏数据可能。 |

### 3. 功能逻辑风险

| 排查项 | 结论 | 具体表现与影响 |
|--------|------|----------------|
| 核心功能 | **低风险** | 上传失败会返回错误信息；删除后前端会刷新列表；翻译状态轮询与取消逻辑完整。存在「永久删除后翻译 PDF 仍可被直接 URL 访问」的遗留问题。 |
| 边界情况 | **低风险** | 大文件、空 full_text、无 metadata 时有校验或降级（如 chat 用 metadata 拼接）；网络中断时前端需自行重试，后端无重试。 |
| 重复操作 | **低风险** | 翻译接口对「同 paper 同 mode 进行中」会直接返回进度，减少重复任务；上传无防重复提交（连续点击会多份记录）。 |

### 4. 稳定性/性能风险

| 排查项 | 结论 | 具体表现与影响 |
|--------|------|----------------|
| 接口异常处理 | **低风险** | 各路由有 try/catch，返回 500 与统一错误信息，不会导致进程崩溃。 |
| 大文件/长文本 | **低风险** | 代理上传 maxDuration 60s；翻译任务 30 分钟软超时；Chat 将全文注入 prompt，极长全文可能超模型上下文或变慢。 |
| 数据库性能 | **低风险** | 主要表有 user_id、paper_id、status 等索引；无发现明显 N+1 或全表扫。 |

### 5. 部署服务器风险

| 排查项 | 结论 | 具体表现与影响 |
|--------|------|----------------|
| 环境兼容 | **低风险** | 技术栈为常见 Node/Python/Redis，Linux 兼容；路径使用 path 与 env，无写死 Windows 路径。 |
| 配置迁移 | **低风险** | 需在服务器配置同名环境变量或 .env；R2、Supabase 为远程服务，无本地路径依赖。 |
| 服务启动 | **低风险** | docker-compose 中 backend、python-service 设了 restart: unless-stopped；未用 systemd/pm2 时需自行保证进程常驻。 |

### 6. 数据备份/容灾风险

| 排查项 | 结论 | 具体表现与影响 |
|--------|------|----------------|
| 数据库备份 | **有风险** | 未在代码或文档中配置自动备份；依赖 Supabase 云端备份策略，需在 Supabase 控制台确认并了解恢复方式。 |
| 存储文件备份 | **有风险** | R2 未配置版本或跨区复制；误删或桶故障需依赖 Cloudflare/R2 能力与自行快照策略。 |
| 容灾处理 | **有风险** | 无脚本化恢复流程；数据库/ R2 故障需按 Supabase/Cloudflare 文档操作。 |

---

## （十）问题与优化建议（分优先级、可落地）

### 高优先级（必须修复，否则无法上线）

1. **后端接口不做用户身份校验，存在越权**  
   - **修复方法**：在后端从请求头读取 Supabase JWT（如 `Authorization: Bearer <access_token>`），用 Supabase 服务端校验 token 并得到当前用户 id，再与请求中的 userId 或资源所属 user_id 比对，不一致则 403。  
   - **操作步骤**：在 Next 中间件或每个 API 中取 `request.headers.get('Authorization')`，用 `createSupabaseAdmin().auth.getUser(token)` 或 Supabase 提供的 verify 方法得到 user；对 papers/projects/notes/highlights 的增删改查均加上「当前 user.id 与 resource.user_id 一致」的校验。

2. **永久删除论文时未删翻译 PDF，导致 R2 与业务不一致**  
   - **修复方法**：在 DELETE /api/papers/[id] 永久删除分支中，先查 paper_translations 中该 paper_id 的 translated_pdf_url，解析出 R2 key（与 cleanup 脚本一致：取 URL 中 `papers/` 之后），依次 deleteFile(key)，再删 papers。  
   - **操作步骤**：在 backend/app/api/papers/[id]/route.ts 的 permanent 分支中，在删 papers 前增加：查询 paper_translations 的 translated_pdf_url，对每个 URL 解析 key 并调用 deleteFile。

### 中优先级（影响使用体验，上线前建议修复）

3. **上传/删除无原子性，可能产生「有库无文件」或「有文件无库」**  
   - **修复方法**：上传时若 DB 插入失败，在 catch 里根据已生成的 fileKey 调用 R2 DeleteObject（若有）；删除时若 R2 删除失败，可记录到队列或表，由定时任务重试，或至少打明确日志便于人工排查。  
   - **操作步骤**：在 upload/file 的 insert 失败分支中增加「尝试删除刚上传的 R2 key」；删除接口可增加「删除失败 key 写入 redis 或一张 cleanup_log 表」，后续用简单脚本或 cron 重试。

4. **未提供 .env.example，部署时易漏配项**  
   - **修复方法**：在项目根与 backend、python_service 各放一份 .env.example，列出所有键名与说明（值用占位符），不写真实密钥。  
   - **操作步骤**：新建 .env.example，内容如 SUPABASE_URL=、VITE_SUPABASE_URL=、R2_BUCKET_NAME= 等，并在 README 或部署文档中说明「复制为 .env 后填写」。

5. **依赖未锁版本，构建可能不一致**  
   - **修复方法**：前端/后端使用 lockfile（package-lock.json 或 pnpm-lock.yaml）并提交；pip 可使用 requirements.txt 精确版本或 pip-tools 生成。  
   - **操作步骤**：运行 npm install 或 pnpm install 生成/更新 lockfile 并提交；上线构建使用 ci 中 install 时带 --frozen-lockfile。

### 低优先级（上线后可迭代）

6. **AI 对话未保存历史到 chats 表**  
   - 当前仅流式返回，未把 user/assistant 写入 chats；若需「历史对话」功能，可在 chat 接口中在流结束后插入两条记录（user 与 assistant）。

7. **高亮无更新接口，只能删后重建**  
   - 若产品需要「编辑高亮内容/颜色」，可增加 PATCH /api/highlights/[id]，校验 user_id 后更新 position_data、content、color、annotation 等。

8. **数据库与 R2 无自动备份说明**  
   - 在部署文档中写明：Supabase 备份在控制台何处开启、R2 是否开启版本控制或跨区复制，以及简单恢复步骤。

---

## （十一）后续部署服务器核心步骤建议

1. **准备一台服务器**：建议 Linux（如 Ubuntu 22.04），安装 Docker 与 Docker Compose。  
2. **配置环境变量**：在服务器或 CI 中配置与本地等效的 SUPABASE_*、R2_*、LLM_*、OCR_CALLBACK_SECRET、CELERY_* 等；**不要**把 .env 提交到 Git。  
3. **构建与启动**：使用项目内 docker-compose；先 `docker compose build`，再 `docker compose up -d`；确保 Redis、backend、python-service 均健康（healthcheck）。  
4. **前端**：若前后端分离部署，前端 build 后把 dist 放到 Nginx 或后端静态目录，并设置 `VITE_API_BASE_URL` 为后端公网地址。  
5. **域名与 HTTPS**：用 Nginx/Caddy 做反向代理到 backend（3001）与 python-service（8000），并配置 HTTPS（Let’s Encrypt）。  
6. **重点注意**：  
   - 生产与开发使用**不同** Supabase 项目（或至少不同 R2 桶/前缀），避免数据混用。  
   - 上线前完成**高优先级**两项：接口 JWT 校验、永久删除时同步删翻译 PDF。  
   - 在 Supabase 控制台确认 RLS 策略与备份策略；在 Cloudflare 确认 R2 桶访问策略与公网 URL。

---

## 生成说明

本文档依据当前仓库**全量真实代码**生成，未参考、未提及、未对比任何原 PRD。遍历与核对的目录与文件包括但不限于：

- **根目录**：package.json、vite.config.ts、.gitignore、docker-compose.yml  
- **前端**：lib/api.ts、lib/supabase.ts、lib/cache、pages（Dashboard、Reader、Login、Register、ResetPassword、UpdatePassword）、components（reader 下 ReaderPanels、PDFViewer、InspirationNotesPanel 等）  
- **后端**：backend/package.json、backend/app/api 下全部 route.ts（papers、projects、notes、highlights、chat、upload/file、upload/sign、ocr/callback、papers/[id]、translate、translate/cancel、metadata）、backend/lib/supabase.ts、backend/lib/r2.ts、backend/scripts/cleanup-r2-and-db.js  
- **数据库**：supabase/schema.sql、supabase/migrations/001–009 全部 .sql  
- **Python 服务**：python_service/main.py、python_service/tasks/translate.py、python_service/requirements.txt、python_service/config.py、python_service/services/r2_storage.py、python_service/services/supabase_client.py、python_service/services/pdf2zh_next_config.py  

上述范围覆盖了接口、存储、数据库、认证与第三方集成的核心实现，用于保证技术梳理与风险排查的完整性与真实性。
