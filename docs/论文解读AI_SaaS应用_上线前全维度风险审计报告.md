# 论文解读AI SaaS应用 上线前全维度风险审计报告

**文档状态**: 正式报告
**审计目标**: PaperViz 论文解读AI SaaS应用
**审计级别**: 全量代码、配置与业务逻辑深度审计

根据您的要求，我以资深全栈安全专家、SaaS产品合规顾问与AI应用运维架构师的身份，针对 PaperViz 项目（前端 React/Next.js，后端 Node.js，集成 Python PDF/翻译微服务，底层基于 Supabase 和 R2 存储）执行了全维度风险排查。以下是审计结果及可落地的修复方案。

---

## 第一部分：【上线前必须紧急修复的高风险问题清单】

以下问题若不修复，将直接导致资金损失、数据恶意篡改、服务器宕机或严重合规隐患，**必须在上线前修复完结**。

### 1. 【资金池击穿风险】AI 流式对话中途断开导致 Token 计费被绕过（高危）
* **问题描述**：在 `backend/app/api/ai-assistant/route.ts` 中，当客户端发起流式请求（SSE）时，如果用户在生成过程中途强行断开连接（Abort/刷新页面），`for await (const chunk of stream)` 循环将被中断抛出异常，此时执行流程直接跳转至 `finally { controller.close() }`。由于 **扣费与用量统计逻辑（Step 4）位于 try 块内部循环之后**，一旦中途断开，系统将**完全不会扣除任何 Token 额度**，但云端大模型 API 此时已经产生了实际计费与计算开销。恶意用户可通过脚本"无限发起请求并在结束前一秒截断"，实现免费无限白嫖高级模型。
* **影响范围**：所有接入大模型的对话接口。
* **触发条件**：用户端主动取消请求或网络中断。
* **可直接执行的修复方案**：
    在 `finally` 块中加入计费逻辑的兜底处理。使用累加的 `totalTokens` 状态，不管是否抛出异常，只要产生了输出，都在 `finally` 或 `catch` 中执行 `updateUserUsage`。
    ```typescript
    // backend/app/api/ai-assistant/route.ts
    let inputTokens = 0, outputTokens = 0, actualModel = ''; // 在 try 外部声明
    try {
        // ... (流式读取) ...
        outputTokens = Math.ceil(fullResponse.length / 4); // 实时累加
    } finally {
        if (outputTokens > 0) {
            // 异步扣除费用，即使前端断开连接也在后台完成
            const chatCost = calculateChatCost(inputTokens, outputTokens, actualModel);
            await updateUserUsage(userId, {
                chat_tokens_used: Number(quotaInfo.usage.chat_tokens_used) + (inputTokens + outputTokens),
                cost_total_monthly: Number(quotaInfo.usage.cost_total_monthly) + chatCost
            });
        }
        controller.close();
    }
    ```
* **修复时限**：**上线前必须修复**。

### 2. 【未授权越权篡改】内部 API 认证机制“Fail-Open”（故障开放）漏洞（高危）
* **问题描述**：在 `backend/app/api/ocr/callback/route.ts` 和 `backend/app/api/papers/[id]/metadata/route.ts` 中，鉴权逻辑为：
    `if (callbackSecret && authHeader !== 'Bearer ${callbackSecret}') { return 401 }`
    **致命缺陷**：如果生产环境 `.env.production` 漏配或未正确加载 `OCR_CALLBACK_SECRET`（值为 undefined 或 빈字符串），`callbackSecret` 的布尔判断为假，该 `if` 分支永远不会执行！这意味着鉴权直接失效，任何人都可以向 `/api/papers/[id]/metadata` POST 任意数据，恶意覆盖或删除其他用户的论文解析结果。且全局 `middleware.ts` 已经对这些路径特权放行。
* **影响范围**：论文数据完整性，恶意覆盖导致内容错乱。
* **可直接执行的修复方案**：改变逻辑为“Fail-Secure”（故障拒绝），强制要求密钥存在且配对。
    ```typescript
    const callbackSecret = process.env.OCR_CALLBACK_SECRET;
    // 强制：如果环境变量未配置，拒绝所有请求
    if (!callbackSecret || authHeader !== `Bearer ${callbackSecret}`) {
        return NextResponse.json({ error: '未授权的请求或服务器配置错误' }, { status: 401 });
    }
    ```
* **修复时限**：**上线前必须修复**。

### 3. 【攻击面暴露】任意文件上传导致潜在存储型 XSS /钓鱼文件托管（高危）
* **问题描述**：在 `backend/app/api/upload/file/route.ts` 中，仅通过 `file.type !== 'application/pdf'` 校验类型。攻击者可用 BurpSuite 篡改 HTTP 报文，将恶意 HTML 文件（含 JS 脚本）的 Content-Type 改为 `application/pdf` 进行上传。R2 最终可能以原后缀提供下载，当用户访问此链接时即触发 XSS 攻击，平台可能被用于分发恶意软件，从而遭遇域名封禁。
* **可直接执行的修复方案**：引入 `file-type` 库检查文件魔数（Magic Bytes），并校验强制后缀名。
    ```typescript
    // backend/app/api/upload/file/route.ts
    import { fileTypeFromBuffer } from 'file-type';
    
    // ... 在读取 fileBuffer 后 ...
    const fileBuffer = Buffer.from(await file.arrayBuffer());
    const typeInfo = await fileTypeFromBuffer(fileBuffer);
    
    if (!typeInfo || typeInfo.mime !== 'application/pdf') {
        return NextResponse.json({ error: '文件签名校验失败：仅支持真实的不可伪造的 PDF' }, { status: 400 });
    }
    // 强行把 R2 Key 的后缀改为 .pdf
    const fileKey = generateFileKey(userId, file.name) + '.pdf'; 
    ```
* **修复时限**：**上线前必须修复**。

### 4. 【服务器宕机】PyMuPDF 在 Celery Worker 中导致内存耗尽（OOM）（高危）
* **问题描述**：`pdf_service/tasks/extract.py` 中 `fitz.open(stream=pdf_bytes, filetype="pdf")` 将 100MB 上限的 PDF 整个装载进内存中，若是扫描版/矢量复杂的长篇 PDF，解析时峰值内存可能飙升至原文件大小的 5-10 倍（500MB~1GB），如果有 4 个并发 Worker，服务器内存极易被瞬间榨干导致系统 OOM 崩溃（宕机）。
* **可直接执行的修复方案**：不要使用内存流，将其持久化写入本地再打开。
    ```python
    import tempfile
    # pdf_service/tasks/extract.py
    with tempfile.NamedTemporaryFile(delete=False, suffix=".pdf") as tmp_file:
        tmp_file.write(pdf_bytes)
        tmp_file_path = tmp_file.name
    
    try:
        doc = fitz.open(tmp_file_path)
        # ...处理...
        doc.close()
    finally:
        os.remove(tmp_file_path)
    ```
* **修复时限**：**上线前必须修复**。

---

## 第二部分：【分模块全量审计结果】

### 模块一：网络安全与攻击面全量排查
* **【高风险】内部 API Fail-Open 越权漏洞**：（见第一部分报告）。
* **【高风险】任意文件上传风险**：（见第一部分报告）。
* **【中风险】缺乏全局防护与安全清洗头**：`backen/next.config.mjs` 中未配置 HTTP Security Headers。
    * **修复**：在 `next.config.mjs` 中增加 `X-DNS-Prefetch-Control`, `X-Frame-Options` (DENY), `X-Content-Type-Options` (nosniff) 等头部。
* **【中风险】由于接入了 AI 渲染，存在 XSS 隐患**：`components/MarkdownRenderer.tsx` 引入了 `rehype-raw` 解析 HTML，未挂载 `DOMPurify` 或者 `rehype-sanitize`。AI 的输出存在幻觉，如果不慎输出了危险 HTML 标签 `<img src=x onerror="...">`，或用户将恶意的 PDF 文字喂给 AI，将导致前端 XSS。
    * **修复**：安装 `rehype-sanitize` 并在组件中应用：`rehypePlugins={[rehypeRaw, rehypeSanitize, rehypeKatex]}`。
* **【优化建议】预检路径安全**：`middleware.ts` 放行了 `OPTIONS` 请求的所有用户头，是合理的 CORS 处理。但密码安全目前依赖 Supabase，需在 Supabase 项目后台强制开启 "强密码策略"。

### 模块二：AI接口与Token成本管控风险排查
* **【高风险】流失断开导致的 Token 逃逸（零扣费）漏洞**：（见第一部分报告）。
* **【中风险】无意义/异常Token的调用未拦截**：前端允许发送 "空字符串" 或是全标点符号给大模型。
    * **修复**：在 `api/ai-assistant/route.ts` 顶端加入输入过滤：`if(query.trim().length <= 1) return error`。
* **【优化建议】引入成本熔断二级缓冲**：在 `checkCostCeiling` 中，警报阈值为 90%，但缺乏“熔断当天超频调用用户”的防损机制。若突发高频请求，账单可能在 10 分钟内穿透 100%。应利用 Upstash/Redis 设置“单用户单日最高允许 Token 数”（哪怕是付费用户）。

### 模块三：存储与服务器资源超量风险排查
* **【高风险】Celery Worker OOM 问题**：（见第一部分报告）。
* **【中风险】全局接口未配置 Rate Limiting，防刷防扒库不足**：仅对话接口配置了限流，注册、上传、创建项目接口（如 `api/upload/file/` 或 `api/projects`）完全暴露在外。攻击者可狂刷创建项目接口迅速导致 Supabase 数据库脏数据横穿，触发外键约束性能瓶颈。
    * **修复**：在 `middleware.ts` 结合 Redis 实现基于 IP 地址的全局接口每分钟最高 N 次的频控限制 （例如，每分钟最多新建 5 个 Project）。
* **【优化建议】无效论文缓存生命周期**：清理脚本 `cleanup/route.ts` 写得很出色，已经能关联删掉 R2 里面的原文和译文。不过在 `translation_service` 中的报错任务可能留下僵尸文件，清理逻辑必须涵盖所有 `parse_status=failed` 的超过 3 天的历史文件。

### 模块四：法律合规与知识产权风险排查（ToB/生成式AI严控）
* **【中风险】缺乏国家强制的实名注册校验**：`schema.sql` 里面 `handle_new_user` 在插入 profile 时没校验是否绑定手机号。《生成式人工智能服务管理暂行办法》明确要求 AI 需“基于手机号码等真实身份信息”。
    * **修复**：必须在 Supabase 的 Auth 中禁用纯 Email 注册，接入国内短信服务（整合到 Next.js），或在首次登录弹窗强制绑定手机号方可使用功能。
* **【中风险】AI 生成标识遗漏**：虽然《产品合规声明》里写了免责，但在应用界面上，需要对所有的 AI 翻译大纲和对话回复在 UI 面板底部加注：“本内容由AI生成，存在错误可能，仅供参考”。缺乏此提示，可能遭到网信办的合规抽查处罚。
* **【中风险】开源协议污染风险 (AGPL-3.0)**：项目里 `translation_service` 引入了 `pdf2zh_next` (基于 AGPL-3.0)。AGPL要求任何与其"链接"的代码都需要开源。你的架构非常聪明，把 `translation_service` 拆作了微服务（通过 HTTP 甚至只通过 Celery broker通信）。
    * **合规要求**：确保 `translation_service` 微服务本身的 Docker 镜像和调用封装代码完全对外开源。主业务后端（`backend`）由于是通过 HTTP/RPC 松耦合集成，可受到“通过网络交互但不属于同一进程”的庇护而不被传染，但你必须将 `translation_service` 的 Github 链接放在网页底部明显位置。

### 模块五：业务逻辑与功能安全风险排查
* **【中风险】僵尸并发占用额度**：在 `quota.ts` 的 `checkTranslationQuota` 取了 `usage.translate_running_tasks`，但 Celery 任务若遇 Worker 崩溃重启，状态永远在 `translating`，导致用户 `running_tasks` 永远无法扣减，用户会被永久锁定翻译功能。
    * **修复**：编写一个 Node 脚本加到你的 Cron 中（或者在 `cleanup` route中），若翻译任务 `updated_at` 距今超过 2 小时且状态不为 `completed` 或 `failed`，将其强制置为 `failed`。

### 模块六：部署、运维与容灾风险排查
* **【低风险】日志审计持久性不足**：Next.js `console.log` 虽然在 Vercel / Docker logs 里可见，但无结构化处理，不利于日后的“举证”需求。
    * **修复**：集成轻量级日志监控如 `Winston/Pino` 输出 json 格式日志，收集到日志系统（如阿里云 SLS 或 Loki），满足网安法 6 个月留存要求。
* **【低风险】本地构建和线上 Env 的污染**：发现根目录既有 `.env.example` 又有 `.env.development`，在 Docker 或 CI 构建时需要绝对避免把 development 环境和 Key 打进 Image 里。在 Dockerfile 阶段 3 要有清晰的环境变量重置。

---

## 第三部分：【上线后7天内必须完成的优化清单】
1. **接入前端 XSS 清洗器**：在 `MarkdownRenderer.tsx` 安装并集成 `rehype-sanitize`，防止恶意文献污染。
2. **全局 API 防护与频控机制**：重构 `middleware.ts` 引入 Upstash Redis Global Rate limiting。
3. **僵尸任务回收调度**：实现一个接口将执行时间超 3 小时的 `translating` 翻译状态强制置位 `failed`。
4. **前端实名制与免责提示**：界面加入强制手机号校验浮层，底部加入“AI生成产物，仅供参考”字眼以及对 AGPL 翻译组件开源代码存储库的链接。

---

## 第四部分：【上线后长期风险管控方案】
1. **云上 WAF 与 DDoS 盾配置**：在 Cloudflare 接入层上，配置挑战规则阻止僵尸网络恶意刷量。禁止对 `/api/ai-assistant` 和 `/api/papers/*/translate` 两个重开销路由的高频访问。
2. **合规审计自动化与数据备份化**：基于已写好的 `/api/papers/cleanup` 创建每日定时 Cron 作业。在 Supabase 开启 PITR（按时间点恢复备份）功能（至少 7 天窗口）。
3. **内容安全巡检系统建设**：若产品支持“公开发布笔记/论文”，必须接入第三方文本图片合法合规机审平台（如阿里云/腾讯云的内容安全 API）。

---

## 第五部分：【上线前最终 Checklist】
- [ ] **高危漏洞1修补**：AI SSE 对话 API 的 `finally` 块中已加入计费代码兜底结算。
- [ ] **高危漏洞2修补**：内部回调 API (`metadata/route.ts` 等) 断言 `OCR_CALLBACK_SECRET` 空值将直接拒绝服务。
- [ ] **高危漏洞3修补**：文件上传引入 `file-type` 的二进制头魔数校验，杜绝恶意 HTML。
- [ ] **高危漏洞4修补**：`pdf_service` 中将 PyMuPDF 打开流模式替换为 TempFile 落地模式，避免进程 OOM 宕机。
- [ ] **环境变量审计**：确保生产环境的 `SUPABASE_JWT_SECRET` 与 `SUPABASE_SERVICE_ROLE_KEY` 与开发环境隔离且强密码。
- [ ] **存储清理任务联调**：验证自动清理 API (`api/papers/cleanup/route.ts`) 正常执行无异常，未报 R2 SDK 错误。

---

## 第六部分：【突发场景应急处理手册】
1. **AI Token 被恶意刷暴（收到配额告警短信）**：
   - 即时操作：登录 Cloudflare 或代理环境，直接下架对应的 AI API 请求网关（暂切 503），或在后端服务器设置环境变量 `CHAT_ALLOW=false` 进行全局熔断。
   - 数据层面：进入 Supabase `quota_operation_logs` 溯源用户 IP，对该账号直接进行冻结封禁，随后上报客服中心解释原因。
2. **论文存储服务宕机 / 用户反映文件无法下载**：
   - 检查 Cloudflare R2 面板，是否是因为 CDN 账单欠单 / 信用额度超限；如果不是，检查预签名 URL 的过期时间偏移（服务器时钟是否被意外改变）。
3. **遭遇爬虫海量创建假论文**：
   - 开启 Cloudflare Under Attack Mode（攻击模式五秒护盾），拦截恶意机器人；并在后端 API Gateway 修改 Rate Limiting 限制 `POST /api/upload/file` 阈值为 `5 requests / hr / IP`。
4. **收到官方部门“虚假/侵权内容”下架函**：
   - 无需关闭全站，进入 Supabase 控制台，对点名论文在 `papers` 表中执行 `UPDATE papers SET status='failed', full_text='封禁下架' WHERE id=xx`，同步手动通过 R2 界面删除对应静态资源文件。并在 1 小时内向对应诉求部门回函提供处理截图。
