# 论文解读AI SaaS应用 上线前全维度风险审计与修复报告

> **审计执行人：** 资深全栈安全专家、SaaS产品合规顾问
> **审计对象：** PaperViz 论文解读 AI SaaS 应用全量代码、配置、数据库及依赖
> **审计时间：** `2026-02-25`
> **核心结论：** 发现 **2 个致命高危漏洞** 必须在上线前立即修复，否则将导致严重的数据越权和服务器入侵风险。其余模块整体表现良好，存储额度和合规隔离机制已初步建立。

---

## 第一部分：【上线前必须紧急修复的高风险问题清单】

### 1. 致命漏洞：Python 后端核心接口存在严重的“未授权访问与越权 (IDOR)”风险
* **问题描述**：`python_service/main.py` 中的 `/api/etl/trigger` 接口完全没有任何身份验证中间件或 JWT 校验。接口直接从请求体 `ETLTriggerRequest` 中读取 `user_id` 并信任该参数。
* **风险等级**：🔴 **极高风险 (亟待修复)**
* **影响范围**：恶意攻击者可伪造任意 `user_id` 来触发高昂开销的 ETL 解析任务（消耗极大的 Token 和算力），甚至可以通过遍历 `paper_id` 来操控或重置其他用户的解析任务，形成典型的 Broken Access Control (越权)。
* **触发条件**：向暴露的 `http://[系统IP或域名]:8000/api/etl/trigger` 发送构造好的 POST 请求。
* **修复方案**：
    1. 在 `main.py` 引入鉴权依赖，或者只允许内网 Next.js API 网关调用，且通过内部 Signature/Secret 校验：
    ```python
    # 示例修复：增加内部调用的固定 Token 前置校验
    INTERNAL_SECRET = os.getenv("PYTHON_API_SECRET", "default_secret")

    from fastapi import Security, Depends
    from fastapi.security import APIKeyHeader
    api_key_header = APIKeyHeader(name="X-Internal-Secret")

    def verify_internal_secret(api_key: str = Security(api_key_header)):
        if api_key != INTERNAL_SECRET:
            raise HTTPException(status_code=403, detail="Forbidden")

    @app.post("/api/etl/trigger", dependencies=[Depends(verify_internal_secret)])
    async def trigger_etl(req: ETLTriggerRequest):
        # ... 原代码 ...
    ```
    2. 同步在 Next.js 的转发层加上 `X-Internal-Secret` 请求头。
* **修复时限**：**上线前必须完成**

### 2. 高危漏洞：Redis 服务公网端口暴露风险
* **问题描述**：项目位于根目录的 `docker-compose.yml` 中，`redis` 服务配置了 `ports: - "6379:6379"`。
* **风险等级**：🔴 **高风险**
* **影响范围**：如果部署宿主机的防火墙（如 UFW）未正确拦截 Docker 创建的 iptables 规则，Redis 6379 端口将直接暴露在公网，且配置中未设置 `--requirepass` 密码登录。这会遭受经典的 Redis 未授权访问漏洞攻击（写入挖矿木马、拉取反弹 shell、删库清空缓存）。
* **触发条件**：外网直接通过 IP 和 6379 端口连接。
* **修复方案**：
    由于 Redis 仅需供内部的 Next.js 和 Celery Worker 使用，不需要映射到宿主机公网，直接移除 `ports` 映射：
    ```yaml
    # docker-compose.yml
      redis:
        image: redis:7.0-alpine
        container_name: paperviz-redis
        # 移除下方的端口映射
        # ports:
        #   - "6379:6379" 
        volumes: ...
    ```
* **修复时限**：**上线前必须完成**

---

## 第二部分：【分模块全量审计结果】

### 模块一：网络安全与攻击面
* **【高风险】内部微服务无认证**：Python ETL 与 Translation 微服务缺乏调用鉴权拦截机制（已在第一部分指出）。
* **【中风险】跨站请求伪造 (CSRF)**：API 未强制验证 `Origin` 和 `Referer`。Next.js `middleware.ts` 捕获了 JWT 但对跨域未作白名单强限制规则。
  * **修复方案**：在 `middleware.ts` 中校验请求来源是否为可信域名。
* **【低风险】缺乏更严格的安全响应头**：Next.js `next.config.mjs` 需要补充 `Strict-Transport-Security`, `X-Content-Type-Options`, `Content-Security-Policy`。
* **【优化建议】**：前端可集成防重放攻击 (Nonce 机制)。验证码应在登录/重置密码处强制开启。

### 模块二：AI接口与Token成本管控
* **【中风险】ETL 任务限流缺失**：当前 Next.js 的 `ai-assistant` 有 Redis RateLimit (30次/60秒)，但 Python 端处理 PDF 解析的 ETL 缺乏针对单用户的并发限流机制。
  * **修复方案**：限制同一用户在解析状态(`parsing`)中的论文数量不得超过 2 篇，超标直接在接口返回 429。
* **【中风险】AI接口失败无限报错风险**：`llm.ts` 调用 OpenAI/Qwen 时无明确的重试次数与指数退避断路器，如果 API 超时，可能导致卡死并持续重试。
  * **修复方案**：结合 `tenacity` (Python侧) 和 `p-retry` / 自定义重试逻辑 (Next侧)，限定最大重试 3 次。
* **【优化建议】**：预处理截断机制。上传论文 PDF 时应当识别空白页、冗余参考书目页并排除在 OCR 提取范围外，大幅减少模型 Context Window Token 开支。

### 模块三：存储与服务器资源超量管控
* **【中风险】存储数据生命周期 (R2 孤儿清理)**：`app/api/upload/file/route.ts` 如果数据库创建记录失败会尝试去删除 R2 对象，但应用欠缺定时清理机制。一旦用户取消上传或者解析失败的残留临时文件，会造成昂贵的 S3/R2 费用累积。
  * **修复方案**：为 R2 Bucket 设置对象生命周期(Lifecycle Rules)，例如将前缀包含 `temp/` 的文件配置为 3 天后自动清理。
* **【低风险】多用户上传相同 PDF 未做去重 (Deduplication)**：当前按 `userId + filename` 存储。
  * **优化建议**：计算文件 SHA256 作为 Key，若 Hash 已存在直接复用 R2 url 创建 `paper` 记录，极大降低存储开销与重复解析 Token 费用。

### 模块四：法律合规与知识产权
* **【高风险】用户注册免责与合规协议前置校验缺失预警**：目前虽在 `docs` 存放了完善的法务文书（《PaperViz产品合规法律声明等》），但若前台注册页面缺少“我已阅读并同意并授权”的强制勾选框，合规声明将视为无效。
  * **修复方案**：确保前端注册组件存在不可默认勾选的合规条款选择框。
* **【中风险】AI 来源免责提示**：在所有生成最终解读报告的底部，强制注入标识语：“*本文本由 AI 辅助生成，仅供参考，不对其学术准确度承担责任*”。
* **【优化建议】**：继续保持 `Translation-Service`（引入基于 AGPL 的组件）与其他闭源控制平台的独立微服务解耦调用，遵守开源协议的同时维护自身核心资产。

### 模块五：业务逻辑与功能安全漏洞
* **【中风险】未发现第三方支付签名强校验 (若存在付费墙)**：当前利用 `getUserQuotaInfo` 依靠数据库表数值控死额度；但是，如果未来引入微信支付/Stripe，若无严格验签和基于事务的写操作，可伪造 Callback 修改额度表。
  * **修复方案**：接入支付时务必配置 Webhook Secret，并对 `users.quota` 或 `orders` 进行乐观锁(Optimistic Locking)或悲观锁控制以防并发超卖、0元购漏洞。

### 模块六：部署、运维与容灾
* **【优    秀】Dockerfile 安全加固良好**：应用了 Multi-stage 构建与 `nextjs:nodejs` 非 root 降级运行。
* **【中风险】数据库日志与备份不足**：Supabase `schema.sql` 无相关定期全量 dump 脚本挂载至异地冷备；业务未接入错误监控平台 (Sentry)。
  * **修复方案**：编写 Cronjob 调用 `pg_dump` 每天凌晨备份 Supabase 并推送至 R2 私有桶；Next.js 注入 Sentry SDK 收集不可预见崩溃。

### 模块七：第三方依赖与供应链安全
* **【低风险】依赖漏洞滞后**：当前未集成锁定构建扫描流程，例如 Next.js `package.json` 的版本符号使用了 `~5.8.2` 甚至 `^` 模糊配置，容易拉取到具有供应链投毒的次级版。
  * **优化建议**：在 Github Actions CI 中强制使用 `npm audit` / `pip-audit`，任何 `High/Critical` 漏洞构建直接中断。

---

## 第三部分：【上线后7天内必须完成的优化清单】
1. **R2 桶自动过期策略**：控制台上开启未解析成功、废弃论文相关碎片的 3天过期 lifecycle 断点策略。
2. **论文级内容散列去重(Hash Deduplication)**：修改 `upload/file/route.ts` 处理逻辑：先取哈希，查DB是否存在。
3. **引入 Sentry 监控与 Webhook Alert（飞书/企业微信告警）**：出现内部服务器 500、AI接口连续响应失败超过 10 秒主动向运维群报警。
4. **日志归档轮转**：Celery 和 Python 服务的标准输出应被 Promtail 或类似 Fluentd 组件收集并滚动归档，防止打满 `paperviz_server` 宿主机磁盘。

---

## 第四部分：【上线后长期风险管控方案】
* **监控矩阵机制**：部署 Grafana + Prometheus 的基础设施。需要呈现的核心指标看板包括：
  1. 次级接口状态图表 (FastAPI, Next.js, 状态码 5xx / 4xx 曲线)。
  2. 【成本防御】AI API的调用成功率与 Qwen/OpenAI Token 每小时流水核算（与业务额度核对表配平，防止刷接口造成的账本资损）。
  3. 各 Docker Container Memory 使用率监控。
* **渗透提保策略**：建议每半年进行一次灰盒渗透测试，检查最新业务迭代引入的逻辑越权、跨站问题；随时跟进《数据安全法》对出入境模型数据要求。

---

## 第五部分：【上线前最终 Checklist】
- [ ] 【必须】完成 Python Service `/api/etl/trigger` 的 API Key 或内部 JWT 中间件鉴权修复！
- [ ] 【必须】移除 `docker-compose.yml` 中 Redis 的 6379 公网暴露端口！
- [ ] 【必须】前台注册页面实装《隐私政策》《用户协议》的强制同意勾选框！
- [ ] 【验证】前端针对已失效凭证发起的访问是否被全面弹回登录界面？
- [ ] 【验证】免费测试账户无论高并发操作均无法越过设定的单日/总额 Token 上限。
- [ ] 【核实】使用非本人 `userId` 篡改 `headers/payload` 是否均能获得 `403/401` 的 HTTP 拒绝？

---

## 第六部分：【突发场景应急处理手册】
针对可能的灾难场景的 SOP 响应手册：

| 突发场景 | 判定标准 | 第一处理(紧急熔断) | 后续恢复措施 |
| --- | --- | --- | --- |
| **异常 Token 脱库被刷** | 第三方后台账单飙升 / API监控每分钟调用增高 300% | 立即重启修改环境变量中的 API Secret `LLM_MODEL_API_KEY`；在 DB 层暂时将全站新解析请求的 Status 置为 `freeze`。 | 排查调用 IP、接口请求路径，封禁异常 User 账号，补上被刷越权或限流漏洞后解除 Freeze。 |
| **遭遇大流量 DDoS 打击** | 站点响应超时 504 / 宽带占满 | 立即套上 Cloudflare 或云提供商的高级 Web 应用防火墙 (WAF)，开启 'I am under attack' 大流量清洗模式。 | 梳理 Nginx/网关日志，提取恶意 IP 段并交予防火墙封禁；关闭业务并不必须暴露的公网端点。 |
| **用户隐私、涉政合规举报** | 收到网信办下架通知 / 平台接到严重学术违规侵权投诉 | 在后台一键禁用该文章分享 ID 并在数据库 `papers` 将该 UUID 进行硬阻断/销毁；冻结发文用户资格。 | 回复下流监管机构查封结果；从审核系统升级文本关键词屏蔽 (Text Moderation API 集成)。 |
| **服务器宿主挂机 (OOM等)** | 所有微服务 502 / SSH卡死无法登录 | 云面板发起硬重启虚拟机。 | 查阅 `docker` 或 `/var/log/syslog` 寻获内存暴涨主因。通过修改 Docker `limits.memory` 压制资源上限。 |
