# PaperViz 技术梳理与上线前排查文档

---

## （一）文档基础信息

| 项目 | 内容 |
|------|------|
| **文档版本** | v1.1 |
| **生成时间** | 2026-02-20（代码更新后复评） |
| **项目名称** | PaperViz |

### 1. 项目实际核心定位/功能（纯基于代码实现）

**一句话概括**：面向科研人员的论文阅读 AI 辅助工具——用户可上传 PDF 论文、按项目/课题管理、在阅读器内进行原文/翻译对照阅读、高亮与笔记持久化，并基于论文全文与 AI 对话、获取翻译（含异步 PDF 级翻译）。

### 2. 项目整体开发完成度（百分比估算）

**整体完成度约 90%**（核心读写、主流程与**资源归属权限**已贯通；仅取消翻译未做归属校验、笔记/高亮创建未校验论文归属，以及对话未落库等小缺口）。

#### 已完全实现的核心功能模块（分点列出 + 核心实现说明）

- **用户认证与会话**：基于 Supabase Auth 的注册、登录、重置/更新密码；前端用 JWT 访问后端，后端 middleware 校验 JWT 并写入 `x-user-id`；**业务接口统一通过 `backend/lib/auth.ts` 的 `getUserId(request)` 取当前用户 ID，不再信任前端传入的 userId**。
- **项目（课题）管理**：项目的增删改查；GET 与 POST 使用 `getUserId(request)` 取用户 ID 再查/写；PATCH/DELETE 使用 `getUserId` 并在更新/删除时加 `.eq('user_id', userId)`，**即强制用 x-user-id 做归属校验**。
- **论文上传与列表**：支持单文件 PDF 上传（最大 50MB）；`/api/upload/sign` 与 `/api/upload/file` **均从 JWT 取 userId（getUserId），不信任请求体/FormData 的 userId**；论文列表 GET 不再接受 query 的 userId，**改为从 JWT 取 userId 再查 papers**；支持按 projectId、status、includeDeleted 筛选。
- **论文单条增删改查**：GET/PATCH/DELETE 均先 `getUserId`，再在查询/更新/删除时加 `.eq('user_id', userId)`，**无归属则返回 404「论文不存在或无权访问/操作」**；永久删除时先删原文 PDF 的 R2 文件，**再查 paper_translations 并删除 translated_pdf_url/immersive_pdf_url 对应的 R2 文件**，最后删 papers 行（关联表 CASCADE）。
- **文件存储**：PDF 存于 Cloudflare R2；key 规则 `papers/{userId}/{timestamp}_{sanitizedFilename}`；**upload/file 在 DB 插入失败时会回滚已上传的 R2 文件（deleteFile），避免孤儿文件**。
- **论文结构化元数据**：GET `/api/papers/[id]/metadata` **先校验论文归属（papers.user_id === x-user-id）**，通过后再查 paper_metadata/paper_figures；POST 同路径供 Python/OCR 回调写入（校验 OCR_CALLBACK_SECRET）。
- **翻译（PDF 级）**：POST/GET `/api/papers/[id]/translate` **在查 paper 时加 .eq('user_id', userId)**，无归属则 404；取消接口见「功能不完整」；永久删除论文时已同步删除翻译 PDF 的 R2 对象。
- **AI 对话（研读助手）**：POST `/api/chat` **取 getUserId 后查 papers 时加 .eq('user_id', userId)**，防止越权读取他人论文全文。
- **高亮与笔记**：列表与单条增删改均使用 `getUserId`，写操作用 JWT 中的 userId；PATCH/DELETE 笔记/高亮均加 `.eq('user_id', userId)`；**创建笔记/高亮时未校验 paper 是否属于当前用户**（见「功能不完整」）。
- **OCR/全文回调、新用户自动初始化**：逻辑同前（OCR 回调密钥校验；触发器创建 profile、默认项目与 Demo 论文）。

#### 已实现但功能不完整的模块（分点列出，说明缺失）

- **取消翻译接口**：`POST /api/papers/[id]/translate/cancel` **未调用 getUserId，也未校验该 paper 是否属于当前用户**；任意登录用户若知他人 paperId 可取消他人正在进行的翻译任务。
- **笔记/高亮创建**：`POST /api/notes`、`POST /api/highlights` 使用 getUserId 写入 user_id，但**未校验 body.paperId 对应的论文是否属于当前用户**；通过直接调 API 可在他人论文下创建笔记/高亮（前端正常流程不会进入他人论文，故实际影响有限）。
- **对话历史持久化**：Chat API 仍仅用请求体中的 history 做上下文，**未将对话写入 chats 表**。
- **PDF 解析与元数据写入**：前端上传后调 Python parse_pdf（legacy 转发到翻译）；独立的「OCR 解析 + 写 paper_metadata」完整链路是否由 Python 实现需另行确认；元数据 POST 已由 OCR_CALLBACK_SECRET 保护。

#### 代码中无任何实现的空白功能点（仅基于路由/注释）

- **无**：未发现仅预留路由且完全无实现逻辑的接口。

---

## （二）项目全量技术栈与目录结构

### 1. 技术栈清单（六类 + 用途白话说明）

| 分类 | 技术名称 + 版本 | 实际用途（白话） |
|------|----------------|------------------|
| **前端** | React 18.3、React Router 6.22、Vite 5.4、TypeScript 5.8 | 页面与路由；Vite 构建与开发；TS 类型约束。 |
| **前端** | Supabase JS 2.95 | 前端登录态、会话、JWT；不直接写业务表。 |
| **前端** | react-pdf 10.3、pdf-lib 1.17、jspdf 4.1 | PDF 渲染与操作；阅读器内原文/翻译 PDF。 |
| **前端** | Tiptap 3.19、Katex、react-markdown、remark/rehype | 富文本笔记、公式、Markdown 渲染。 |
| **后端** | Next.js 14.2（App Router）、Node 20+ | 后端 API 与中间件；端口 3001。 |
| **后端** | Supabase JS 2.45（服务端）、pg 8.18 | 服务端 Service Role 访问 DB，绕过 RLS。 |
| **后端** | AWS SDK S3 3.540 | 对接 Cloudflare R2：预签名、上传、删除。 |
| **后端** | OpenAI SDK 4.77、jose（JWT 校验） | 对话调 DashScope；middleware 用 jose 校验 Supabase JWT。 |
| **数据库** | PostgreSQL（Supabase 托管） | 用户配置、项目、论文、笔记、高亮、元数据、翻译状态等。 |
| **本地/云存储** | Cloudflare R2（S3 兼容） | 用户 PDF、翻译结果 PDF；R2_PUBLIC_URL 公网访问。 |
| **第三方 API/依赖** | 阿里云 DashScope（Qwen）、pdf2zh_next 2.0、Redis、Celery | 对话 Qwen-Plus；翻译在 Celery 内用 pdf2zh_next；Redis 作队列与结果后端。 |
| **开发/构建** | npm、Vite、Next.js build、Python 3、FastAPI、Uvicorn、Celery | 前端/后端构建；Python 翻译服务与异步任务。 |

### 2. 核心代码目录结构（按根目录梳理）

| 路径 | 实际作用与核心内容 |
|------|---------------------|
| **/** | 项目根；前端入口、路由、组件与 API 封装。 |
| **/lib/** | 前端：api.ts、supabase.ts、env.ts、cache.ts、pdfUtils.ts。 |
| **/backend/** | Next.js 后端；API、鉴权、存储与 DB。 |
| **/backend/app/api/** | **接口与权限**：upload/file、upload/sign；papers、papers/[id]、papers/[id]/metadata、papers/[id]/translate、translate/cancel；projects、projects/[id]；notes、notes/[id]；highlights、highlights/[id]；chat；ocr/callback。 |
| **/backend/middleware.ts** | **用户权限**：/api 请求校验 JWT，写请求头 `x-user-id`；白名单：/api/ocr/callback、/api/papers/[id]/metadata（POST 需密钥）。 |
| **/backend/lib/auth.ts** | **用户权限**：`getUserId(request)` 从请求头取 x-user-id 并返回 401 若缺失；`requirePaperOwnership`、`requireProjectOwnership` 校验资源归属。 |
| **/backend/lib/** | supabase.ts、env.ts、r2.ts（R2 上传/删除/预签名）、ensureProfile.ts、proxy.ts。 |
| **/python_service/** | FastAPI 翻译编排、Celery 任务、R2/Supabase 服务封装。 |
| **/supabase/** | schema.sql、migrations/*.sql（表结构、RLS、触发器）。 |
| **/.env.example、.env.development、.env.production**（根、backend、python_service） | 环境变量示例与按环境分离；敏感项不提交。 |

### 3. 项目运行逻辑（大白话分步骤）

1. **用户打开应用**：前端从 Supabase 取登录态；已登录则进 Dashboard。
2. **Dashboard**：后端从 JWT 解析出用户 ID，只返回该用户的项目与论文列表；可创建/编辑/删除项目，上传 PDF、删除/恢复论文。
3. **上传 PDF**：前端调 `/api/upload/sign` 或 `/api/upload/file`，**后端不再使用前端传的 userId，一律用 JWT 中的用户 ID**；文件写入 R2、记录写入 papers；若 DB 插入失败（upload/file），会删除刚上传的 R2 文件。
4. **阅读器**：按 paperId 请求论文详情与元数据；**后端会校验该论文是否属于当前用户**，否则 404；高亮、笔记的增删改查均带当前用户身份。
5. **翻译**：提交/查询翻译均校验论文归属；Celery 执行翻译后结果 PDF 存 R2，状态写 paper_translations；**取消翻译接口当前未做论文归属校验**。
6. **AI 对话**：后端按 paperId 取论文时**只允许当前用户的论文**，再拼全文调 DashScope 流式返回。
7. **删除论文**：永久删除时删原文 PDF 与**翻译 PDF** 的 R2 文件，再删 DB 记录，关联表 CASCADE 删除。

---

## （三）核心功能模块实际实现详情

### 模块 1：用户认证与会话

1. **核心实现功能**：Supabase Auth 注册/登录/重置与更新密码；前端请求后端携带 JWT；middleware 校验 JWT 并写入 x-user-id；业务层通过 `getUserId(request)` 取当前用户。
2. **核心代码逻辑**：middleware 解析 JWT 的 sub → x-user-id；各 API 调用 `getUserId(request)`，缺失则返回 401。
3. **功能实现限制**：无 .edu 等业务限制；密码流程依赖 Supabase 邮件与回调 URL。
4. **已知代码问题**：无；jose 为 middleware 依赖，若未在 backend/package.json 显式声明可补上。

### 模块 2：项目（课题）管理

1. **核心实现功能**：项目列表、创建、更新、删除；**全部使用 getUserId，PATCH/DELETE 加 .eq('user_id', userId)**。
2. **核心代码逻辑**：GET/POST 用 getUserId 后按 user_id 查/插；PATCH/DELETE 用 getUserId 并在 update/delete 条件中加 user_id。
3. **功能实现限制**：无越权风险。
4. **已知代码问题**：无。

### 模块 3：文献上传与删除

1. **核心实现功能**：单文件 PDF 上传（类型与 50MB 校验）；预签名或服务端代理上传 R2；**userId 一律来自 getUserId**；论文列表 GET 从 JWT 取用户 ID；单篇 GET/PATCH/DELETE 均校验归属；**永久删除时删除原文 + 翻译 PDF 的 R2 文件**；**upload/file 在 DB 插入失败时回滚 R2（deleteFile）**。
2. **核心代码逻辑**：upload/sign、upload/file 开头即 getUserId，用该 userId 生成 key 与写 papers；papers 的 GET/PATCH/DELETE 均 .eq('user_id', userId)；永久删除先删 R2 再删 DB。
3. **功能实现限制**：仅 PDF、50MB；同用户同秒多文件靠 timestamp 区分 key；若 file_url 无法解析出 papers/ 子串则仅打日志不删 R2。
4. **已知代码问题**：无。

### 模块 4：PDF 阅读与元数据

1. **核心实现功能**：GET 论文详情与 metadata **均先校验论文归属**，再查 paper_metadata、paper_figures；POST metadata 由 OCR_CALLBACK_SECRET 保护。
2. **核心代码逻辑**：GET papers/[id] 与 GET papers/[id]/metadata 均 getUserId 后 .eq('user_id', userId) 查 papers，无则 404。
3. **功能实现限制**：无。
4. **已知代码问题**：无。

### 模块 5：双语翻译（PDF 级）

1. **核心实现功能**：提交与查询翻译均校验论文归属；**取消翻译未校验归属**；永久删除论文时已删翻译 PDF 的 R2。
2. **核心代码逻辑**：POST/GET translate 在查 paper 时 .eq('user_id', userId)；cancel 直接转发 Python，未取 userId。
3. **功能实现限制**：取消接口存在越权取消他人任务的可能。
4. **已知代码问题**：无。

### 模块 6：AI 研读助手（对话）

1. **核心实现功能**：按 paperId 取全文时 **.eq('user_id', userId)**，防止越权；流式返回；历史仅来自请求 body，未写 chats 表。
2. **核心代码逻辑**：getUserId 后从 papers 查 full_text 时加 user_id 条件。
3. **功能实现限制**：对话未落库。
4. **已知代码问题**：无。

### 模块 7：笔记与高亮

1. **核心实现功能**：列表与单条均 getUserId，PATCH/DELETE 加 .eq('user_id', userId)；**创建时未校验 paper 是否属于当前用户**。
2. **核心代码逻辑**：GET 按 paperId + 当前 userId 查；POST 用 getUserId 写 user_id，未查 papers.user_id。
3. **功能实现限制**：直接调 API 可在他人 paperId 下创建笔记/高亮（数据归属仍为当前用户）。
4. **已知代码问题**：无。

### 模块 8：文件存储与操作

1. **核心实现功能**：R2 存 PDF；key 为 papers/{userId}/{timestamp}_{sanitizedFilename}；上传身份强制 JWT；删除论文时删原文 + 翻译 PDF；upload/file 有 DB 失败回滚 R2。
2. **核心代码逻辑**：见模块 3 与第六节。
3. **功能实现限制**：无重命名/移动/去重；数量未限制。
4. **已知代码问题**：无。

---

## （四）后端接口全量清单（100% 基于代码）

以下为**已实现**的接口；**用户权限校验**列中「是（JWT+归属）」表示需 JWT 且接口内用 x-user-id 做了资源归属校验。

| 接口名称 | 请求方式 | 接口路径 | 核心入参（必填/可选） | 核心出参 | 是否做用户权限校验 | 接口实际作用（白话） |
|----------|----------|----------|------------------------|----------|--------------------|----------------------|
| 上传-代理上传 | POST | /api/upload/file | file, projectId(可选) | paper, publicUrl, fileId | 是（JWT+归属，userId 仅来自 JWT） | 接收 PDF，上传 R2 并创建 papers，DB 失败则回滚 R2 |
| 上传-预签名 | POST | /api/upload/sign | filename, contentType, projectId(可选) | uploadUrl, publicUrl, fileId | 是（JWT+归属） | 生成 R2 预签名 URL 并创建 papers 记录 |
| 论文列表 | GET | /api/papers | projectId, status, includeDeleted(可选) | papers[] | 是（JWT+归属，userId 仅来自 JWT） | 仅返回当前用户的论文列表 |
| 论文创建 | POST | /api/papers | filename(必), fileUrl, status, title, authors, year, projectId(可选) | paper | 是（JWT+归属） | 手动创建论文记录，user_id 来自 JWT |
| 论文详情 | GET | /api/papers/[id] | includeMetadata(可选) | paper, metadata?, figures? | 是（JWT+归属） | 仅可查本人论文 |
| 论文更新 | PATCH | /api/papers/[id] | title, authors, year, status, progress, project_id, full_text, deleted_at(可选) | paper | 是（JWT+归属） | 仅可更新本人论文 |
| 论文删除 | DELETE | /api/papers/[id] | permanent(可选) | success, message | 是（JWT+归属） | 软删或永久删（含原文+翻译 R2） |
| 论文元数据-查询 | GET | /api/papers/[id]/metadata | sections, summaryOnly(可选) | metadata, figures, totalSections, totalFigures | 是（JWT+归属） | 仅可查本人论文元数据 |
| 论文元数据-写入 | POST | /api/papers/[id]/metadata | sections[], figures[](body), Authorization: Bearer OCR_CALLBACK_SECRET | success, message | 部分（密钥校验） | 供 Python/OCR 写入 |
| 翻译-提交 | POST | /api/papers/[id]/translate | mode(可选) | success, status, task_id 等 | 是（JWT+归属） | 仅可对本人论文提交翻译 |
| 翻译-状态/结果 | GET | /api/papers/[id]/translate | - | status, progress, translated_pdf_url 等 | 是（JWT+归属） | 仅可查本人论文翻译状态 |
| 翻译-取消 | POST | /api/papers/[id]/translate/cancel | - | success, message | **部分（仅 JWT，未校验论文归属）** | 取消翻译任务；当前可越权取消他人任务 |
| 项目列表 | GET | /api/projects | - | projects[] | 是（JWT+归属） | 仅返回当前用户项目 |
| 项目创建 | POST | /api/projects | title(必), subtitle, color(可选) | project | 是（JWT+归属） | 创建项目，user_id 来自 JWT |
| 项目更新 | PATCH | /api/projects/[id] | title, subtitle, color(可选) | project | 是（JWT+归属） | 仅可更新本人项目 |
| 项目删除 | DELETE | /api/projects/[id] | - | success | 是（JWT+归属） | 仅可删除本人项目 |
| 笔记列表 | GET | /api/notes | paperId(必) | notes[] | 是（JWT+归属） | 按 paperId + 当前用户查笔记 |
| 笔记创建 | POST | /api/notes | paperId, content(必), format(可选) | note | 是（JWT）；**未校验 paper 归属** | 创建笔记，user_id 来自 JWT |
| 笔记更新 | PATCH | /api/notes/[id] | content(必) | note | 是（JWT+归属） | 仅可更新本人笔记 |
| 笔记删除 | DELETE | /api/notes/[id] | - | success | 是（JWT+归属） | 仅可删除本人笔记 |
| 高亮列表 | GET | /api/highlights | paperId(必), source(可选) | highlights[] | 是（JWT+归属） | 按 paperId + 当前用户查高亮 |
| 高亮创建 | POST | /api/highlights | paperId, positionData(必), content, color, annotation, source(可选) | highlight | 是（JWT）；**未校验 paper 归属** | 创建高亮，user_id 来自 JWT |
| 高亮删除 | DELETE | /api/highlights/[id] | - | success | 是（JWT+归属） | 仅可删除本人高亮 |
| AI 对话 | POST | /api/chat | question, paperId(必), history(可选) | 流式 SSE | 是（JWT+归属） | 仅可基于本人论文对话 |
| OCR 回调 | POST | /api/ocr/callback | paperId, success(必), text, error(可选), Authorization: Bearer OCR_CALLBACK_SECRET | success, message | 部分（密钥） | 接收 OCR 结果更新 papers |

**仅预留路由但未实现逻辑的接口**：无。

---

## （五）数据库实际设计详情

### 1. 全量表清单与用途（白话）

| 表名 | 实际用途 |
|------|----------|
| **profiles** | 用户配置，与 Supabase auth.users 一对一；usage_limit、is_pro、display_name、avatar_url。 |
| **projects** | 课题/项目，归属 user_id，用于对论文分组。 |
| **papers** | 论文主表：file_url、filename、title、full_text、status、authors、year、progress、deleted_at、project_id、user_id。 |
| **chats** | 单轮对话记录（当前 Chat API 未写入，表结构已存在）。 |
| **highlights** | 高亮/划线，关联 paper、user，含 source(original/translated)、position_data、content、annotation、color。 |
| **paper_metadata** | 论文章节结构化数据：section_type、section_title、content、page_start/end、sort_order、token_count、summary、keywords。 |
| **paper_figures** | 论文图表索引：figure_type、caption、description、page_number、position_data、image_url 等。 |
| **notes** | 笔记，关联 paper、user，content 为 Tiptap JSON，format 如 tiptap_json。 |
| **paper_translations** | 翻译任务与结果：status、translation_mode、celery_task_id、进度、translated_pdf_url、immersive_pdf_url、错误信息等。 |

### 2. 分表详细设计（核心表字段摘要）

**profiles**：id(UUID,PK,引用 auth.users)、usage_limit、is_pro、display_name、avatar_url、created_at、updated_at；默认 usage_limit=20、is_pro=false、时间 NOW()。

**projects**：id(UUID,PK)、user_id(UUID,FK profiles)、title、subtitle、color、created_at、updated_at；索引 idx_projects_user_id。

**papers**：id(UUID,PK)、project_id(UUID,FK projects,SET NULL)、user_id(UUID,FK profiles)、file_url、filename、title、full_text、status(paper_status 枚举)、authors、year、progress、deleted_at、created_at、updated_at；索引 user_id、project_id、status。

**chats**：id(UUID,PK)、paper_id(UUID,FK papers CASCADE)、user_id(UUID,FK profiles CASCADE)、role、content、created_at。

**highlights**：id(UUID,PK)、paper_id、user_id、position_data(JSONB)、content、annotation、color、source(original/translated)、created_at、updated_at；索引 paper_id、user_id。

**paper_metadata**：id(UUID,PK)、paper_id(UUID,FK papers CASCADE)、section_type、section_title、content、page_start、page_end、sort_order、token_count、summary、keywords、created_at；索引 paper_id、section_type。

**paper_figures**：id(UUID,PK)、paper_id、figure_type、caption、description、page_number、position_data、image_url、sort_order、created_at；索引 paper_id、figure_type。

**notes**：id(UUID,PK)、paper_id、user_id、content、format、created_at、updated_at；索引 paper_id、user_id。

**paper_translations**：id(UUID,PK)、paper_id(UUID,FK papers CASCADE,唯一)、status、translation_mode、celery_task_id、progress_*、translated_pdf_url、immersive_pdf_url、error_message、started_at、completed_at 等；约束 status 为 pending/queued/downloading/translating/uploading/completed/failed/cancelled 等。

### 3. 表关联关系（大白话）

- **profiles** 与 auth.users 一一对应；projects、papers、notes、highlights、chats 的 user_id 都指向 profiles(id)。
- **projects**：一个用户多个项目；papers.project_id 指向 projects(id)，项目删除时论文的 project_id 置空。
- **papers**：一个用户多篇论文；chats、highlights、notes、paper_metadata、paper_figures、paper_translations 均通过 paper_id 关联；删除 paper 时这些表随 CASCADE 删除。

### 4. 数据库操作逻辑

- **新增**：papers 在上传接口中 insert；projects、notes、highlights 在对应 POST 中 insert；paper_translations 由 Python 服务 upsert。
- **删除**：论文永久删除时先删 R2（原文+翻译 PDF）再 delete papers，highlights、notes、chats、paper_metadata、paper_figures、paper_translations 由外键 ON DELETE CASCADE 自动删除；项目删除只删 projects 行。
- **批量/关联**：列表查询均按 user_id 或 paper_id 筛选；无跨 R2 与 DB 的事务，upload 回滚在应用层。

---

## （六）文件存储与操作核心实现

### 1. 存储方式

- **位置**：Cloudflare R2（桶名 R2_BUCKET_NAME）；公网 URL 由 R2_PUBLIC_URL 与 key 拼接。
- **内容**：用户上传的 PDF（原文）、翻译结果 PDF；笔记内容在 DB（notes.content）；图表截图 URL 可在 paper_figures.image_url。

### 2. 上传逻辑

- **前端**：类型与大小可再校验；调用 upload/sign 或 upload/file 时仍可传 userId（后端已忽略，仅用 JWT）。
- **后端**：**getUserId(request)** 作为唯一 userId；generateFileKey(userId, filename) → `papers/{userId}/{timestamp}_{sanitizedFilename}`；upload/file 先 PutObject 再 insert papers，**若 insert 失败则 deleteFile(key)**；upload/sign 只生成 URL 与 insert，无回滚（前端直传若失败，DB 会留一条 status=uploading，可后续清理）。

### 3. 删除逻辑

- **触发**：DELETE /api/papers/[id]?permanent=true，且**校验 paper.user_id === x-user-id**。
- **后端**：查 paper 的 file_url → 解析 `papers/` 后 key → deleteFile(key)；**再查 paper_translations 的 translated_pdf_url、immersive_pdf_url，逐个解析 key 并 deleteFile**；最后 delete papers（CASCADE 删关联表）。
- **数据库**：papers 及关联表记录删除；**R2**：原文 PDF 与翻译 PDF 均删除（翻译 PDF 已补全）。

### 4. 其他操作

- 重命名、移动、关联课题：通过 PATCH papers 的 title、project_id 实现；R2 key 不变。

### 5. 存储/操作限制

- 单文件 50MB；仅 PDF；数量未限制；key 固定前缀 papers/；同用户同秒多文件靠 timestamp 区分，无 hash 去重。

---

## （七）第三方服务/云资源集成详情

| 服务/资源名称 | 核心实际用途 | 集成完成度 | 配置管理方式 | 密钥/凭证管理 | 调用限流/异常处理 |
|---------------|--------------|------------|--------------|---------------|-------------------|
| Supabase（Auth + PostgreSQL） | 用户认证、数据库、RLS | 完全 | .env 各端 SUPABASE_* | 分环境 .env，未提交；SERVICE_ROLE 仅后端 | 无显式限流 |
| Cloudflare R2 | PDF 存储、预签名上传、公网 URL | 完全 | .env R2_* | 分环境；密钥仅服务端 | 无限流；上传/删除失败打日志或抛错 |
| 阿里云 DashScope（Qwen） | 对话 LLM、翻译用模型 | 完全 | .env LLM_* / DASHSCOPE_* | 分环境；禁止前端暴露密钥 | 对话无限流；Python 翻译有 SlowAPI 5/minute |
| Redis | Celery broker 与 result backend | 完全 | .env CELERY_BROKER_URL 等 | 同环境 | 无应用层限流 |
| Celery + pdf2zh_next | 异步翻译任务、PDF 翻译引擎 | 完全 | .env + Python 包 | 同 DashScope、R2 | 任务超时、重试在 translate 任务中配置 |
| OCR 回调 / 元数据写入 | 回调密钥校验 | 部分 | OCR_CALLBACK_SECRET | 与后端同 env | 仅校验 Bearer 密钥 |
| PaddleOCR | 可选 OCR | 仅预留 | PADDLE_OCR_* | .env 可选 | 未在代码中调用 |
| global-agent / HTTP(S) 代理 | 本地开发访问海外服务 | 完全 | HTTP_PROXY/HTTPS_PROXY | 本地环境 | 无 |

**仅在代码中预留但未实际调用的服务**：PaddleOCR。

---

## （八）环境配置与运行相关详情

### 1. 本地开发环境配置

- **环境要求**：Node.js 18+、Python 3.10+、Redis、Supabase 项目、R2 桶与密钥。
- **核心配置文件**：根目录与 backend、python_service 下的 .env.development（或 .env）；含 VITE_*、SUPABASE_*、R2_*、OCR_CALLBACK_SECRET、LLM_*/DASHSCOPE_*、Celery/Redis、NEXT_PUBLIC_APP_ENV/APP_ENV 等；backend 与 Python 通过 lib/env.ts、config.py 按环境加载。

### 2. 环境隔离情况

- **是否区分环境**：是；通过 .env.development / .env.production 及各子目录同名文件区分。
- **各环境资源是否独立**：文档要求测试与生产使用不同 Supabase 项目、不同 R2 桶与密钥；是否已实际分离需人工核对，代码只按加载到的 .env 使用。

### 3. 项目运行/启动步骤（可直接执行）

1. 克隆代码：`git clone <repo> && cd paperviz`  
2. 安装依赖：根目录 `npm install`；`cd backend && npm install`；python_service 下 `python3 -m venv venv && source venv/bin/activate` 后安装依赖（fastapi、celery、pdf2zh_next、boto3、httpx、python-dotenv 等）。  
3. 配置环境：复制各 .env.example 为 .env.development，在根、backend、python_service 下填写 Supabase、R2、AI、OCR 密钥等。  
4. 启动 Redis：`redis-server` 或 Docker `docker run -d -p 6379:6379 redis`。  
5. 启动后端：`cd backend && npm run dev`（端口 3001）。  
6. 启动 Python 服务：`cd python_service && source venv/bin/activate && uvicorn main:app --host 0.0.0.0 --port 8000`。  
7. 启动 Celery Worker：同目录 `celery -A celery_app worker -l info`。  
8. 启动前端：根目录 `npm run dev`（默认 3000）。  
9. 访问：前端 http://localhost:3000，后端 http://localhost:3001，Python http://localhost:8000/health。

### 4. 依赖包管理

- 版本管理：前端/后端使用 package.json 与 lock 文件；建议上线前 `npm audit` 检查高危依赖；Python 建议用 requirements.txt 固定主要版本。

---

## （九）上线前全维度风险排查

### 1. 安全风险（重点）

| 维度 | 结论 | 具体表现与影响 |
|------|------|----------------|
| **用户权限校验** | **大部分无风险，少数低风险** | **已修复**：论文、项目、笔记、高亮的增删改查及上传、对话、元数据 GET、翻译提交/查询均使用 getUserId 并做归属校验。**剩余**：① **POST /api/papers/[id]/translate/cancel** 未取 getUserId，也未校验 paper 归属，任意登录用户可凭他人 paperId 取消其翻译任务（影响：骚扰或打断他人任务）。② **POST /api/notes、POST /api/highlights** 未校验 body.paperId 是否属于当前用户，可直接在他人的 paperId 下创建笔记/高亮（数据仍属当前用户，且前端无法进入他人论文，实际影响有限）。 |
| **密钥/凭证** | **无风险** | 无硬编码密钥；.env* 已 .gitignore；敏感变量经 env.ts 读取。 |
| **配置文件入 Git** | **无风险** | 仅 .env.example 提交。 |
| **数据传输** | **低风险** | 依赖部署 HTTPS；密码由 Supabase 处理。 |
| **防 SQL 注入** | **无风险** | 参数化查询。 |
| **XSS** | **低风险** | 富文本输出需注意转义/CSP。 |
| **文件上传恶意文件** | **低风险** | 仅允许 application/pdf；可考虑服务端校验 PDF 魔数。 |
| **敏感数据过滤** | **无风险** | 论文全文、元数据、对话均已做归属校验后返回。 |

### 2. 数据一致性风险（重点）

| 维度 | 结论 | 具体表现与影响 |
|------|------|----------------|
| **文件与数据库** | **部分缓解** | **已缓解**：upload/file 在 DB 插入失败时会 deleteFile(key) 回滚 R2；永久删除论文时已删除翻译 PDF 的 R2 文件。**仍存在**：upload/sign 流程若前端直传 R2 成功但后续未正确更新/创建 DB，会留孤儿 R2 或空记录；R2 删除失败时仍继续删 DB（仅打日志），可能留下 R2 孤儿文件。 |
| **关联数据同步** | **无风险** | 永久删除 paper 时 DB CASCADE 正确；R2 原文与翻译 PDF 均删除。 |
| **操作原子性** | **部分缓解** | 上传回滚已做；删除无跨存储事务，R2 失败不阻断 DB 删除。 |

### 3. 功能逻辑风险

| 维度 | 结论 | 具体表现与影响 |
|------|------|----------------|
| **核心功能** | **低风险** | 上传/删除/翻译/对话/笔记/高亮在正常路径下逻辑正确；仅取消翻译存在越权。 |
| **边界情况** | **低风险** | 大文件、空值、错误 ID 有部分校验；可加强超时与重试。 |
| **重复操作** | **低风险** | 未防重复提交，多次上传可能多份记录。 |

### 4. 稳定性/性能风险

| 维度 | 结论 | 具体表现与影响 |
|------|------|----------------|
| **接口异常处理** | **无风险** | 各 route 有 try/catch 与 4xx/5xx，不导致进程崩溃。 |
| **大文件/长文本** | **低风险** | 50MB、100 页限制；极长论文对话可能超上下文。 |
| **数据库性能** | **低风险** | 主要查询有索引。 |

### 5. 部署服务器风险

| 维度 | 结论 | 具体表现与影响 |
|------|------|----------------|
| **环境兼容** | **低风险** | Node/Python/Redis 在 Linux 常见。 |
| **配置迁移** | **低风险** | 生产 .env 需在服务器单独配置。 |
| **服务启动** | **需补全** | 需用 pm2 或 systemd 保持 Next、Python、Celery 常驻。 |

### 6. 数据备份/容灾风险

| 维度 | 结论 | 具体表现与影响 |
|------|------|----------------|
| **数据库备份** | **依赖 Supabase** | 需在控制台确认备份策略。 |
| **存储文件备份** | **无** | R2 依赖 Cloudflare。 |
| **容灾恢复** | **无** | 无文档化恢复步骤。 |

---

## （十）问题与优化建议（分优先级，可落地）

### 高优先级（必须修复，否则建议勿上线）

1. **取消翻译接口做论文归属校验**  
   - **问题**：POST /api/papers/[id]/translate/cancel 未校验该 paper 是否属于当前用户，可越权取消他人翻译。  
   - **方法**：在 cancel 的 route 中先 getUserId(request)，再查 papers 表该 id 且 user_id === userId，无则返回 404，再转发 Python。  
   - **操作**：在 `backend/app/api/papers/[id]/translate/cancel/route.ts` 开头增加 getUserId；用 supabase.from('papers').select('id').eq('id', paperId).eq('user_id', userId).single()，若无则 404，再执行现有 fetch 到 Python。

### 中优先级（影响体验或数据规范，建议上线前修复）

2. **笔记/高亮创建时校验论文归属**  
   - **问题**：在他人的 paperId 下可创建笔记/高亮（仅能通过直接调 API 实现）。  
   - **方法**：POST /api/notes 与 POST /api/highlights 中，在 insert 前先查 papers 表：paper_id === body.paperId 且 user_id === getUserId，无则 404。  
   - **操作**：在 notes/route.ts 与 highlights/route.ts 的 POST 中，getUserId 后增加 supabase.from('papers').select('id').eq('id', paperId).eq('user_id', userId).single()，若无则 return 404。  

3. **upload/sign 的 DB 失败回滚**  
   - **问题**：sign 先 insert papers 再返回 URL，若 insert 成功但前端未完成直传或失败，会留 status=uploading 的空记录；若希望与 upload/file 一致，可在 sign 中先不 insert，仅返回 URL，由前端直传成功后调 POST /api/papers 创建记录（需前后端流程配合）。当前若保留现状，可接受为「可后续清理的中间状态」。  
   - **方法**：可选——sign 只生成 URL 不 insert，由前端上传成功后调 POST papers 创建；或维持现状，定期清理长时间 status=uploading 且无 file_url 有效性的记录。  

### 低优先级（上线后可迭代）

4. **对话历史落库**：在 /api/chat 成功流式返回后，将 user/assistant 消息 insert 到 chats 表（需 paper 归属校验，已满足）。  
5. **jose 依赖**：若 backend 运行时报缺 jose，在 backend/package.json 的 dependencies 中加入 "jose": "^5.x" 并 npm install。  
6. **防重复提交**：前端上传按钮防抖或 disabled；或后端对同用户同文件名短时间去重。  
7. **进程守护与备份**：服务器用 pm2/systemd；Supabase 与 R2 备份策略在控制台确认并文档化。

---

## （十一）后续部署服务器核心步骤建议

1. **准备一台 Linux 服务器**（如 Ubuntu 22.04），安装 Node.js 18+、Python 3.10+、Redis；若用 Docker 则安装 Docker 与 docker-compose。  
2. **配置生产环境变量**：在服务器上创建各目录的 .env.production（或 .env），填写**生产** Supabase、R2、DashScope、OCR_CALLBACK_SECRET 等；**不要**从本机复制带测试密钥的 .env 上传。  
3. **克隆代码并构建**：git clone 后，根目录与 backend 分别 `npm ci` 与 `npm run build`；前端 build 产物在 dist，后端在 backend/.next。  
4. **重点**：生产与测试的 Supabase 项目、R2 桶、密钥必须分离；同一套密钥不要既用于开发又用于生产。  
5. **启动顺序**：先启动 Redis；再启动 Celery Worker（需能连 Redis 与 Supabase/R2）；再启动 Python FastAPI（Uvicorn）；再启动 Next（`next start -p 3001`）；前端若为 SPA，用 Nginx 托管 dist 并反代 /api 到 3001。  
6. **重点**：用 systemd 或 pm2 把 Next、Python、Celery 设为开机自启与失败重启，避免 SSH 断开后进程退出。  
7. **HTTPS**：用 Nginx + Let’s Encrypt 或云厂商 LB 为前端与 API 配置 HTTPS。  
8. **备份**：在 Supabase 控制台确认数据库备份策略；R2 若有重要数据可依赖 Cloudflare 能力；定期备份 .env.production 的离线副本（加密存放）。

---

## 生成说明

本次文档基于**代码更新后**的全量复评生成，已遍历并依据以下内容完成梳理与排查：

- **根目录**：package.json、.gitignore、.env.example、index.tsx、App.tsx、vite.config.ts、lib/*.ts、pages/*.tsx、components/**、types.ts  
- **backend**：package.json、middleware.ts、**lib/auth.ts**、lib/supabase.ts、lib/env.ts、lib/r2.ts、lib/ensureProfile.ts、lib/proxy.ts、app/api/** 下全部 route（upload/file、upload/sign、papers、papers/[id]、papers/[id]/metadata、papers/[id]/translate、papers/[id]/translate/cancel、projects、projects/[id]、notes、notes/[id]、highlights、highlights/[id]、chat、ocr/callback）  
- **python_service**：main.py、config.py、celery_app、tasks/translate.py、services/*.py、schemas、.env.example  
- **supabase**：schema.sql、migrations/*.sql  
- **环境与文档**：.env.example（根、backend、python_service）、docs/环境隔离配置指南.md  

本次复评**重点核对了**：① 所有接口是否使用 getUserId 及资源归属校验；② 上传是否强制使用 JWT 中的 userId 及 upload/file 是否具备 DB 失败回滚；③ 永久删除论文是否删除翻译 PDF 的 R2 文件；④ 翻译提交/查询/取消、笔记与高亮创建是否校验归属。上述结论均已按当前代码如实写入文档。
