# PaperViz AI 阅读助手：核心技术方案与全流程文档
## 一、架构概览 (Architecture Overview)
本系统分为三大核心模组，流水线式协作：
- ETL 预处理模组 (Python Service)：通过调用**云端 API** 使用“PaddleOCR-VL”替代本地部署的 OCR 模型，将非结构化的 PDF 转化为带标签的 Markdown 和高清图表资产，存入 Supabase 和 R2。
- 意图路由模组 (Next.js API)：作为中枢大脑，使用轻量级模型 (qwen-flash) 拦截用户问题，判断意图并分发给特定的 Skill。
- 深度执行模组 (LLM Solver)：各 Skill 携带精准的上下文（Context）和专属 Prompt，调用自带多模态能力的深度推理模型(qwen3.5-plus)生成最终回答。

## 二、第一阶段：ETL 预处理与结构化落库
**核心目标**：将 PDF 转化为机器可读的、带有语义边界的优质数据。

### 1. 解析流水线 (Python Service)
- 触发时机：用户首次打开阅读器时（异步触发），或后台静默队列处理。
- 调用接口：PaddleOCR-VL (云端 API 调用，不进行本地私有化部署)
- **传统解析保底机制 (OCR Fallback)**：如果 PaddleOCR 云端 API 调用失败、超时，或者由于 PDF 扫描质量问题无法生成结构化数据，系统将自动降级使用纯本地的传统 PDF 文本抽取技术PyMuPDF。此时，系统将跳过版面分析和图片的精准视觉挂载，直接提取原文大段纯文本块，将其送入大模型预处理通道，由 AI 阅读助手自主判断上下文并回答问题，确保核心阅读与问答流程不断链。
- 数据清洗逻辑 (JSON to Markdown) 与基于大模型的预处理增强：
  1. **物理分块转语义分块**：将 PaddleOCR 返回的物理篇幅段落（连同图片 Caption）提交给 `qwen-flash` 模型进行二次清洗和语义打标。
  2. **去噪与修复**：修复由于换行产生的断句、拼写错误。
  3. **分类与多标签打标**：`qwen-flash` 对文本进行分类，除基础结构标签（`Abstract`, `Methodology` 等）外，额外附加实体级细化标签（如 `[Hypothesis]`, `[Dataset_Info]`, `[Ablation_Result]`, `[Limitation]`）。
  4. **视觉资产挂载 (Contextual Linking)**：遇到 `[Figure X]` 等表述时，由模型提取上下文核心观点，填入 `paper_figures`。
  5. 结构化 JSON 最终落入 Supabase。

### 2. 数据库设计 (Supabase Schema)
为了支撑精准检索与前端异步状态实时挂载，除主表外设计两张核心资产表以及一张独立的离线任务序列表：

**表 0：etl_tasks（解析任务队列表）**
```sql
CREATE TABLE etl_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  paper_id UUID REFERENCES papers(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  status VARCHAR(20) DEFAULT 'pending', -- pending/running/succeeded/failed/low_quality
  progress INTEGER DEFAULT 0,           -- 提取进度的百分比 0-100 用于前端 Loading
  error_msg TEXT,                       -- 失败原因
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX idx_etl_tasks_paper_id ON etl_tasks(paper_id);
```

**表 1：paper_chunks（文本与代码资产）**
```sql
CREATE TABLE paper_chunks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  paper_id UUID REFERENCES papers(id),
  content TEXT,           -- 转换后的 Markdown 文本片段
  section_type TEXT,      -- 语义大类: 'Abstract', 'Methodology', 'Experiments' 等
  page_nums INTEGER[],    -- 所在页码（用于前端跳转锚点）
  created_at TIMESTAMPTZ DEFAULT NOW()
);
```

**表 2：paper_figures（视觉资产）**
```sql
CREATE TABLE paper_figures (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  paper_id UUID REFERENCES papers(id),
  figure_type TEXT,       -- 'figure' 或 'table'
  caption TEXT,           -- 图片下方的图注文字
  r2_url TEXT,            -- 存储在 Cloudflare R2 的访问链接
  context_text TEXT,      -- 文中提及该图片的周边文本（由解析器提取）
  page_num INTEGER
);
```

## 三、第二阶段：意图识别与轻量级路由 (The Router)
**核心目标**：告别全库向量检索，通过大模型判定用户意图，实现“精准查表”。

### 1. 路由逻辑与智能模式切换 (Next.js 后端)
为了平衡请求速度与质量，系统默认采用**智能路由（Auto Routing）**，不对用户开放频繁、手动的模式切换开关：

- **快速模式 (Fast)**：默认调用 `qwen-flash`。适用于事实提取、概念解释、总结摘要等只需浅层检索和归纳的请求。
- **思考模式 (Thinking)**：调用带有 `enable_thinking=True` 的 `qwen3.5-plus`。适用于方法论批判、公式深度推导等需要长逻辑链条的任务。

**兜底策略 (Fallback)**：
如果中枢 Router 自动分配了“快速模式”，但在出栈结果后，用户认为回答不够深度或不满意，UI 上会提供一个「**用深度思考再次生成**」的选项按钮，点击后则使用 `qwen3.5-plus` 重新解答。这最大程度避免了简单任务被浪费计算资源，也确保了复杂任务有补救深度的通道。

**执行流**：
用户在聊天框输入内容后，中枢 Router 首先调用低成本且响应极快的 `qwen-flash` 分析意图、识别应当进入哪个 Skill，并由此决定当前应当采用快速模式还是思考模式。为避免 Router 出现幻觉或响应乱码，**必须强制要求中枢吐出标准化 JSON 格式，且在置信度过低时实行兜底拦截**。

**Router 标准化输出 JSON 格式要求规范**：
```json
{
  "intent": "contribution_extractor", // 必须与技能库中定义的唯⼀标识（name）保持精准⼀致
  "skill_type": "fast",               // 取值为: fast 或 thinking
  "entity": "Figure 3",               // 若解析出依赖的具体图表实体，填写实体名，否则为 null
  "confidence": 0.98                  // LLM 自己判定的置信度，[0.0-1.0] 的浮点数
}
```
**Router 路由阻断兜底机制**：若 `confidence < 0.5`，或者判读结果的 `intent` 不在预设白名单中，Router 必须将该意图强制设定为 `general_qa_fallback`，抛送给思考模式（Thinking）调用全数据大局统筹处理。

#### 第一类：核心速读与理解 (Understanding)
##### 1. 核心贡献提取 (Contribution Extractor) [Fast 模式]
- 触发场景：用户刚上传论文，或问“这篇文章讲了什么？”、“这篇论文的核心贡献是什么？”、“总结一下主要观点”、“作者主要解决了什么问题？”、“摘要”、“TL;DR”。
- 特征词库：`讲了什么`, `贡献`, `总结`, `摘要`, `主要观点`, `核心问题`, `TL;DR`, `summary`
- 执行逻辑：
  - Context：锁定 Abstract + Introduction (Last part) + Conclusion。
  - 输出：纯文本 Bullet Points，清晰列出：1. 核心问题 2. 解决方法 3. 关键成果。

##### 2. 实验结论速查 (Results Snapshot) [Fast 模式]
- 触发场景：用户问“效果怎么样？”、“SOTA 了吗？”、“实验结果表明了什么？”、“和基线模型相比提升了多少？”、“在XX数据集上的表现如何？”。
- 特征词库：`效果`, `结果`, `SOTA`, `表现表现`, `实验`, `对比`, `提升`, `多好`, `性能`, `指标`
- 执行逻辑：
  - Context：Experiments 章节的文本 + 表格 Caption。
  - 输出：提取关键指标提升幅度。

##### 3. 架构图/表格 智能解说 (Figure/Table Insight) [Thinking 模式]
**技术方案 (核心解法)**：
- 交互：用户在聊天框输入“解释一下图3”、“看一下 Table 2”、“这幅图的架构流程是什么？”、“帮我分析下表格里的数据差异”。
- 特征词库：正则表达式匹配 `图\s?\d+`, `表\s?\d+`, `Figure\s?\d+`, `Table\s?\d+` 及 `架构图`, `流程图`, `柱状图`。
- 数据流：
  1. Router 识别意图 -> 提取实体 Figure 3。
  2. Backend 查询 paper_figures 表，找到 Figure 3 对应的 Cloudflare R2 图片链接（或 Base64）。
  3. 模型调用：qwen3.5-plus支持直接传入图片 URL。
  4. Context：同时传入该图片的 Caption 和在原文中引用的段落（Text Context）。

##### 4. 上下文公式推导 (Contextual Math Decoder) [Thinking 模式]
- 触发场景：用户复制了一段 Ladv​ 的公式文本发送要求讲解，或者问“这个推导步骤是怎么来的？”、“公式(5)里的各变量代表什么？”、“损失函数为什么这样设计？”。
- 特征词库：包含 LaTeX 格式字符 `$`, `_`, `^`、或包含词汇 `公式`, `推导`, `方程`, `变量`, `损失函数`, `Loss`, `Equation`。
- 执行逻辑：
  - 关键点：不能只当通用数学题做。
  - Context：利用向量检索（Vector Search）或关键词匹配，找到该公式在 Methodology 中定义变量的上下文。尝试更多结合论文原文当中的推导过程，去解释这个公式。

##### 5. 术语/概念百科 (Concept Wiki) [Fast 模式]
- 触发场景：用户问“这里的 'Masked Autoencoder' 是指什么？”、“什么是 XX 机制？”、“解释一下文中的专业名词 XX”。
- 特征词库：`是什么`, `什么是`, `解释`, `定义`, `机制`, `是指什么`, `名词解释`, `Concept`。
- 执行逻辑：  
  - Context：Related Work + Introduction。
  - 输出：解释该术语在本文语境下的具体定义。

#### 第二类：批判与审查 (Critique)
##### 6. 方法论审查 (Methodology Critic) [Thinking 模式]
- 触发场景：用户问“这篇论文有漏洞吗？”、“这种方法的局限性是什么？”、“作者在消融实验中遗漏了什么？”、“逻辑严谨吗？”。
- 特征词库：`漏洞`, `局限性`, `缺点`, `不足`, `缺陷`, `批判`, `客观评价`, `Limitation`, `Assumption`。
- 执行逻辑：
  - Context：Methodology + Ablation Study。
  - 输出：列出潜在的 Assumption 弱点或实验不充分的地方。

##### 7. 数据一致性检查 (Data Consistency) [Thinking 模式]
- 触发场景：用户问“这篇论文是否存在表格和图文数据不一致的情况？”、“正文写的提升 5% 和表格 3 对得上吗？”。
- 特征词库：`一致性`, `作假`, `对不上`, `相符`, `冲突`, `矛盾`, `对比图表`。
- 技术方案：
  1. 如果 PDF 解析出的表格是 HTML/Markdown 格式（文本态），直接喂给 LLM 对比。
  2. 如果表格是 图片，则复用 Skill 3的方案：将 Abstract 里的文本宣称（Text）和 Table 图片（Image）同时发给大模型，问它：“文本里说提升了 5%，图片里显示是多少？是否一致？”

#### 第三类：辅助生产 (Production)
##### 8. 代码复现提示词生成器 (Code Prompt Engineer) [Thinking 模式] —— 强烈推荐
- 触发场景：用户说“我想复现这个模块，给我代码提示词”、“帮我写一段针对该方法的 PyTorch 实现 prompt”、“如何用代码复现它的架构？”。
- 特征词库：`代码`, `复现`, `提示词`, `实现`, `PyTorch`, `TensorFlow`, `Prompt`, `伪代码`。
- 执行逻辑：
  - Context：提取 Methodology 中的伪代码、算法步骤、公式以及 Experiments 里的超参数设置。
  - 输出：生成一段高密度的 System Prompt，格式如下：
```markdown
# Role
You are an expert AI engineer.
# Task
Implement the [Model Name] based on the logic below.
# Algorithm Details (Extracted from Paper)
1. Input dimensions: ...
2. Attention mechanism: formula (2) ...
3. Loss function: ...
# Hyperparameters
- Learning rate: 0.001
- Batch size: 32
# User Instruction
Please implement this in PyTorch.
```
- 价值：用户复制这段话，发给 Cursor 或 ChatGPT，就能得到极高质量的代码，而不需要 App 承担生成代码的重计算成本。

##### 9. 引用与综述助手 (Citation Helper) [Fast 模式]
- 触发场景：用户问“怎么引用这篇论文？”、“给我一段能放进文献综述的介绍文字”。
- 特征词库：`引用`, `BibTeX`, `文献综述`, `Reference`, `Cite`, `格式`。
- 输出：BibTeX + 单句综述。

##### 10. 笔记整理师 (Note Synthesizer) [Fast 模式]
- 用户意图：“帮我整理一下论文当中的某个部分，生成一份阅读笔记”、“提炼该文章的金句和知识点”。
- 特征词库：`笔记`, `整理`, `提炼`, `金句`, `心得`, `大纲`, `Mindmap`。
- Skill 逻辑：
  - 数据源：用户自己选定的论文板块 + 论文标题。
  - 输出：结构化的阅读心得。

#### 第四类：通用闲聊与未命中兜底 (General & Fallback)
##### 11. 开放域全文问答兜底 (General QA Fallback) [Thinking 模式]
- 触发场景：当用户的提问极其发散、特殊，或者偏离常规论文分析（如：“根据第七页第三段，作者到底在暗示什么？”、“把本文和某某理论结合起来分析”等），导致 Router 无法计算提取特征，匹配不到前 10 个预设 Skill 时触发。
- 特征词库：`[不在现有特征词库里的长文本问题及非常规请求]`。
- 执行逻辑：
  - Context 聚合：系统将自动跳转到传统的“全文档检索问答 (RAG)”或者提供用户所在当前屏幕视窗（Viewport）前后上下文。如果 PDF 解析由于极端复杂或 OCR 失败回退到了传统的保底纯文本模式，此处也会直接将原文献的粗略段落及前后多页的纯文本强制塞入输入上下文。
  - 核心要求：将用户请求送给大模型（必须采用 Thinking 模式保证泛化理解与关联思考能力）基于所提供的松散原始文本片段，自由交互、自主判断并组织回答逻辑。提供给大模型的 Prompt 应当开放包容，不强行结构化格式。

## 四、第三阶段：核心 Skills 详述与组装
根据 Router 返回的 intent，系统将执行不同的 SQL 查询，并组装特定的 Prompt。

### 1. Skills 逐层披露机制（Progressive Disclosure）
**Skills 逐层披露机制**是 AI Agent（特别是 Claude Skills 和 AgentScope 等框架）中一种**上下文管理策略**，核心思想是**按需分层加载技能内容**，而非一次性全量注入。这极大优化了 Token 使用效率、避免信息过载并解决大模型上下文窗口有限的瓶颈问题。

**三层加载模型详解：**
1. **第一层：元数据层**
   - **内容**：技能名称 (name)、功能描述 (description)、触发条件、依赖工具等轻量信息（YAML格式）。
   - **加载时机**：AI 启动时/探测阶段。不到 100 token/技能，相当于技能的“门牌号”和“身份证”。
2. **第二层：指令层**
   - **内容**：完整 `SKILL.md` 文档，包含详细步骤、工作流程、最佳实践、业务逻辑、注意事项和示例（Markdown格式）。
   - **加载时机**：当 Router (`qwen-flash`) 解析用户请求与元数据描述匹配，决定激活该 Skill 时。提供执行任务的完整操作指南。
3. **第三层：资源层**
   - **内容**：参考资料、API文档、长段的论文 Chunk、相关图表 `Context_Text` 与图片链接等辅助内容。
   - **加载时机**：执行任务过程中需要时按需加载。无固定成本。

**工作流程与优势：**
- **发现阶段**：仅加载所有技能的元数据，保持启动速度快且上下文占用极低。
- **激活阶段**：匹配到相关技能后，动态加载该技能的完整指令层内容。
- **执行阶段**：按照指令执行任务，根据需要进一步从 DB 向量检索并加载资源层。系统为**资源层加载提供 Redis 缓存中间层**，以 `paper_id:intent:entity` 为 Key 构建带生存时间的缓存机制，避免单一用户反复查询带来的数据库并发挤兑压力。
这种策略避免将所有技能内容一次性塞进上下文窗口，使得后续系统可以扩展到数百个专业技能而不崩溃。

**示例：核心贡献提取 (Contribution Extractor) 的后端实现应用**
- **第一层（元数据加载阶段）**：
  在应用启动或 Router 初始化时，仅加载极少的 YAML 信息用于意图识别：
  ```yaml
  name: contribution_extractor
  description: 当用户询问这篇文章主要讲了什么、有啥贡献时触发。
  model: qwen-flash (Fast)
  ```
- **第二层（指令加载阶段）**：
  当 Router 决定调用本技能后，读取具体的 Prompt 模板指令并与上下文合并：
  ```markdown
  # 任务
  结合用户上传论文的摘要和结论，提取 3 个核心 Bullet Points。
  # 规则
  1. 总字数控制在 200 字以内。
  2. 必须包含：核心问题、解决方法、关键成果。
  ...
  ```
- **第三层（资源调度阶段）**：
  在这个执行阶段，后台动态通过 SQL 检索 `paper_chunks` 表中的 `Abstract` 和 `Conclusion` 文本块，将大段文本作为 Resource 注入到模型输入中完成最终推理。

### 2. Prompt 动态提示词配置与热切换管理机制（Dynamic Prompt Management）
无论是现有技能库中的系统提示词，还是未来新增的扩展技能，系统设计必须避免将提示词（Prompts）和系统指令直接硬编码 (Hardcode) 在后端业务逻辑代码中，从而确保高度的可维护性和业务延展性。
- **配置解耦存放**：所有 Skill 的元数据（YAML）、指令层模板（Markdown Prompt）应当剥离出主项目代码库，采用独立存储方案。可以配置在全局项目统一的 `/prompts` 独立配置文件夹中，也可以直接上云，存储于 Supabase 数据库专用的单独表集（例如 `system_global_prompts`）里。
- **模板引擎动态渲染**：系统后端在路由分发确定意图后，读取上述配置库，并依托模板引擎语法（例如 Python 里面的 Jinja2，或者 Node/JS 端简单的字符串插值 `${data}`）在运行时，将获取到的独立上下文参数 `${context}` 以及用户的原始提问 `${user_query}` 动态注入和组合。
- **灵活热更新与随地无缝切换**：
  1. 通过上述独立存储机制与设计，开发者或管理后台能够随时在不重新启动挂载服务（如 Next.js 主服务器模块或 Python Celery 微服务等）的情况下，热修改和调优某个核心模块的系统提示词，大幅缩短 Prompt Engineering 调试和更新上线链路周期。
  2. 针对单个同样的业务需求（例如笔记梳理），系统还可以提供平行预设多套 Prompt 模板配置文件（比如针对论文小白打造的“降维通俗解释版”，或者给严谨教授准备的“极其晦涩硬核版”，以及按双语种翻译偏好分装的版本）。此时，系统在运行过程当中可以直接基于用户客户端偏好的标识（如在 Web 用户中心保存的配置），实时、随用随地灵活调用对应偏好版本的 Prompt，使得同一个功能模块（Skill）完美适配极大差异的多种交流场景和个性诉求。 

## 五、用户体验 (UX)、错误处理与安全熔断机制
### 1. 前端交互细节与追溯机制
- **深度思考再次生成对比视图**：当用户对 Fast 回答不满并触发深度回答时，应用内部交互不应该覆盖旧结果，按钮应呈 `Loading` 态，随后通过“双栏分栏”或者“消息树分支流”的形式呈现，让用户清楚审视两者差距。
- **精准溯源标注 (Citation Pinpoint)**：鉴于科研的严谨特性，依靠 `paper_chunks` 上的精准页码标示，底层 LLM 生成返回答案时务必强制输出其引述所依凭的 Reference Block。前端据此渲染为可互动的“引用上角标”，点击角标自动联动主屏的 PDF 阅读器视窗，无缝跳转至目标页码及高亮源文本所在段。
- **ETL 异步进度监听**：前台阅读器必须绑定 Supabase 的 `etl_tasks` 表实现界面级的全局消息总线或 SSE。将后台实体的 `parse_progress` 具体映射成 UI 顶层加载横条进度。

### 2. 核心容错处理及系统级防灾降级方案
- **LLM 全局智能重试 (Tenacity/Retry)**：面对偶发的幻觉或 DashScope/Aliyun 接口网络抖动，系统底层代码 (例如针对 Python Server 和 Next API 的包装器) 必须增加基于指数退避算法的自动重试机制（默认不超过三次）。捕获异常后要返回给前端友好标准的 JSON Error。
- **Redis 全局防刷限流器 (Rate-Limiter)**：在 API `/api/papers/[id]/chat` 最外围实施单用户与 IP 并发的强制锁。对于恶意疯狂点击与触发对话造成的恶意消耗（同时积压大量大模型网络长链接）要予以抛弃和拦截提示，保护内部计算栈的稳态。

### 3. 数据隐私与本地脱敏开关配置 (Data Governance)
论文本身的非公开性和机密性极强，为此将在用户设置区添加**“提交时隐私智能脱敏”**配置开关：
- 开启后，在向外部大底座投喂全文进行清洗或深挖问答之前，使用本地轻量脱敏过滤库，主动将未发布文稿里的敏感学者姓名、涉及的高秘科研数据和机构组织名作模糊泛化或匿名 ID 替换。
- 在用户手册及服务声明处公示大模型调用的纯临时性流式传输政策（零保留/无数据沉淀协议条款）。为可能的 B 端客户（如有企业化独立私有库或内网化场景）预设可一键重置 Endpoint 为本地量化模型（如 `vLLM+Qwen-72B-Int4`）的独立调用参数。

## 六、开发实施路径建议 (Roadmap)
为了保证架构的顺利演进，建议分为三个核心阶段推进：

### 阶段一：基础设施层与 ETL 预处理 (Infrastructure & ETL)
1. **Python Service 环境搭建与接口联调**：在 `python_service` 中打通异步解析队列，对接并测试 PaddleOCR-VL **云端 API**，确保获取精确的版面数据（无需本地部署庞大的模型权重）。
2. **大模型重构洗点**：引入 `qwen-flash` 承担从 PaddleOCR 物理分块到“语义打标”的清洗工作，确保 Markdown 排版正确且含多维标签。
3. **数据库迁移与测试**：编写并执行 Supabase 迁移脚本（创建 `paper_chunks` 和 `paper_figures`），测试高精度图表能否成功上传 R2 并正确关联至数据库字段。

### 阶段二：意图路由中枢与核心基础技能 (Router & Base Skills)
1. **路由中枢构建**：在 Next.js API 层设计 `/api/papers/[id]/chat` 接口，接入极速版 `qwen-flash` 进行 Query 意图分类。
2. **“快速模式（Fast）”基础技能开发**：优先开发与测试基于浅层文字的归纳能力，涵盖技能 1 核心贡献提取、技能 2 实验结论速查、技能 5 概念百科、以及涉及论文外壳的技能 9 与 10。
3. **UI/UX 连通**：在前端完成 `StudyAssistantPanel`（研读助手聊天面板）的状态管理逻辑，实现对话流式输出 (SSE) 的渲染，并加入供用户挽救结果的“用深度思考再次生成”按钮，确保用户体验平滑过渡。

### 阶段三：深度推理与多模态功能拓展 (Advanced Thinking & Multimodal)
1. **“思考模式（Thinking）”对接**：调用 `qwen3.5-plus` 视觉与带有思维链 `enable_thinking=True` 的推理引擎。
2. **高级/重度技能开发**：
   - 实现依赖于图文并茂的“技能 3: 架构图/表格 智能解说”（需组装 R2 图片 URL 与 Prompt 输送给 LLM）。
   - 落地难度较大的长逻辑链条任务：如“技能 4: 公式推导”、“技能 6: 方法论审查” 与“技能 8: 代码复现提示词生成器”。
3. **架构打磨与性能追踪**：固化“逐层披露 (Progressive Disclosure)”的三层接口标准设计；进行系统级压力测试与容错监控，为 API 引入 Rate Limit 以及 Redis 并发缓存防刷策略。

## 七、落地关键补充规范
为保障系统在前后端、微服务交织下稳定运行，各模组落地必须严格遵循如下规范：

### 1. 数据库与存储规范
- **必要索引建立**：在 Supabase 中对核心查询链路建立索引，如 `paper_chunks` 表的 `(paper_id, section_type)` 联合索引，及 `paper_figures` 表的 `(paper_id, page_num)` 联合索引，加速大并发状态下的 SQL 意图匹配查询速度。
- **状态流转白名单**：对 `papers` 表或 `etl_tasks` 表的状态字段（`parse_status`）设置严格枚举类型（`unparsed/parsing/parsed/failed/low_quality`），严禁业务层传入脏状态引发前端解析器异常。

### 2. 代码职责与目录规范
- **Python ETL 微服务**：保持高度的单一职责，在 `python_service` 内部单独剥离 `etl/` 或 `parser/` 目录，将“PDF 拉取、OCR 触发、结构化去噪、长文分块落库”拆分为相互独立无副作用的 Function。
- **Next.js 路由与提示词库**：所有大模型系统提示词与 Few-Shot Example 严禁硬编码在 Controller 中，应存入专有的 `prompts/` 文件夹或云端动态配置平台。新增 `api/router/` 目录用于处理意图识别路由，`api/skills/` 用于存放各自独立的技能逻辑。

### 3. API 调用与秘钥规范
- 任何云服务（PaddleOCR-VL、Qwen 家族、Supabase、R2）秘钥只允许通过 Node/Python `.env` 加载，避免硬编码。
- 对各第三方大模型和 OCR 的输出，后台要编写通用的标准化解析器 (Adapter)，统一捕捉返回体里的 Result 剥离出核心字串，统一抛出系统级 Error。

## 八、技术流水线当中调用各款模型api方法及其相关能力介绍
### Qwen-Flash
#### 模型限流与上下文
- 最大输入长度：997K
- RPM：30000
- 上下文长度：1M
- 最大输出长度：32K
- TPM：10000000
- 输入模态：文本
- 输出模态：文本

#### API代码示例
```python
from openai import OpenAI
import os

client = OpenAI(
    # 如果没有配置环境变量，请用阿里云百炼API Key替换：api_key="sk-xxx"
    api_key=os.getenv("DASHSCOPE_API_KEY"),
    base_url="https://dashscope.aliyuncs.com/compatible-mode/v1",
)

messages = [{"role": "user", "content": "你是谁"}]
completion = client.chat.completions.create(
    model="qwen-flash",  # 您可以按需更换为其它深度思考模型
    messages=messages,
    extra_body={"enable_thinking": True},
    stream=True
)
is_answering = False  # 是否进入回复阶段
print("\n" + "=" * 20 + "思考过程" + "=" * 20)
for chunk in completion:
    delta = chunk.choices[0].delta
    if hasattr(delta, "reasoning_content") and delta.reasoning_content is not None:
        if not is_answering:
            print(delta.reasoning_content, end="", flush=True)
    if hasattr(delta, "content") and delta.content:
        if not is_answering:
            print("\n" + "=" * 20 + "完整回复" + "=" * 20)
            is_answering = True
        print(delta.content, end="", flush=True)
```

### Qwen3.5-Plus
Qwen3.5原生视觉语言系列Plus模型，基于混合架构设计，融合了线性注意力机制与稀疏混合专家模型，实现了更高的推理效率。

#### 模型限流与上下文
- 最大输入长度：991K
- RPM：30000
- 最大输入长度(思考)：983K
- 上下文长度：1M
- 最大输出长度：64K
- TPM：5000000
- 最大输出长度(思考)：64K
- 最大思维链长度：80K
- 输入模态：文本、图片
- 输出模态：文本

#### API代码示例
```python
from openai import OpenAI
import os

client = OpenAI(
    # 如果没有配置环境变量，请用阿里云百炼API Key替换：api_key="sk-xxx"
    api_key=os.getenv("DASHSCOPE_API_KEY"),
    base_url="https://dashscope.aliyuncs.com/compatible-mode/v1",
)

messages = [{"role": "user", "content": "你是谁"}]
completion = client.chat.completions.create(
    model="qwen3.5-plus",  # 您可以按需更换为其它深度思考模型
    messages=messages,
    extra_body={"enable_thinking": True},
    stream=True
)
is_answering = False  # 是否进入回复阶段
print("\n" + "=" * 20 + "思考过程" + "=" * 20)
for chunk in completion:
    delta = chunk.choices[0].delta
    if hasattr(delta, "reasoning_content") and delta.reasoning_content is not None:
        if not is_answering:
            print(delta.reasoning_content, end="", flush=True)
    if hasattr(delta, "content") and delta.content:
        if not is_answering:
            print("\n" + "=" * 20 + "完整回复" + "=" * 20)
            is_answering = True
        print(delta.content, end="", flush=True)
```

#### Qwen3.5支持同步调用的工具
##### 1. 联网搜索
**调用示范**：
```python
# 导入依赖与创建客户端...
response = client.responses.create(
    model="qwen3-max-2026-01-23",
    input="杭州天气",
    tools=[
        {"type": "web_search"},
        {"type": "web_extractor"},
        {"type": "code_interpreter"}
    ],
    extra_body={"enable_thinking": True}
)

import os
from openai import OpenAI

client = OpenAI(
    # 若没有配置环境变量，请用百炼API Key将下行替换为：api_key="sk-xxx",
    api_key=os.getenv("DASHSCOPE_API_KEY"),
    base_url="https://dashscope.aliyuncs.com/compatible-mode/v1",
)
completion = client.chat.completions.create(
    model="qwen-plus",
    messages=[
        {"role": "system", "content": "You are a helpful assistant."},
        {"role": "user", "content": "杭州明天天气如何"},
    ],
    extra_body={"enable_search": True}
)
print(completion.choices[0].message.content)
```

##### 2. 代码解释器
为获得最佳回复效果，尤其是在解决数学计算、数据分析类问题时，建议同时开启 code_interpreter 工具。这将允许模型在需要时调用代码解释器，提高结果的准确性。

**调用示范**：
```python
# 导入依赖与创建客户端...
response = client.responses.create(
    model="qwen3-max-2026-01-23",
    input="123的21次方是多少？",
    tools=[
        {"type": "code_interpreter"},
        {"type": "web_search"},
        {"type": "web_extractor"},
    ],
    extra_body={
        "enable_thinking": True
    }
)
print(response.output_text)

import os
from openai import OpenAI

client = OpenAI(
    # 若没有配置环境变量，请用百炼API Key将下行替换为：api_key="sk-xxx",
    api_key=os.getenv("DASHSCOPE_API_KEY"),
    base_url="https://dashscope.aliyuncs.com/api/v2/apps/protocols/compatible-mode/v1"
)

response = client.responses.create(
    model="qwen3-max-2026-01-23",
    input="12的3次方",
    tools=[
        {
            "type": "code_interpreter"
        },
        {
            "type": "web_search"
        },
        {
            "type": "web_extractor"
        }
    ],
    extra_body = {
        "enable_thinking": True
    }
)
# 取消以下注释查看中间过程输出
# print(response.output)
print("="*20+"回复内容"+"="*20)
print(response.output_text)
print("="*20+"Token 消耗与工具调用"+"="*20)
print(response.usage)
```

### PaddleOCR-VL
PaddleOCR-VL 是一款先进、高效的文档解析模型，专为文档中的元素识别设计。其核心组件为 PaddleOCR-VL-0.9B，这是一种紧凑而强大的视觉语言模型（VLM），它由 NaViT 风格的动态分辨率视觉编码器与 ERNIE-4.5-0.3B 语言模型组成，能够实现精准的元素识别。该模型支持 109 种语言，并在识别复杂元素（如文本、表格、公式和图表）方面表现出色，同时保持极低的资源消耗。

通过在广泛使用的公开基准与内部基准上的全面评测，PaddleOCR-VL 在页级级文档解析与元素级识别均达到 SOTA 表现。它显著优于现有的基于Pipeline方案和文档解析多模态方案以及先进的通用多模态大模型，并具备更快的推理速度。这些优势使其非常适合在真实场景中落地部署。

**调用文档链接**：https://ai.baidu.com/ai-doc/AISTUDIO/2mh4okm66

#### 服务基础操作规范
HTTP请求方法为POST。请求体和响应体均为JSON数据（JSON对象）。

**请求处理成功时响应体属性**：
|名称|类型|含义|
|---|---|---|
|logId|string|请求的UUID。|
|errorCode|integer|错误码。固定为0。|
|errorMsg|string|错误说明。固定为"Success"。|
|result|object|操作结果。|

**请求处理未成功时响应体属性**：
|名称|类型|含义|
|---|---|---|
|logId|string|请求的UUID。|
|errorCode|integer|错误码。与响应状态码相同。|
|errorMsg|string|错误说明。|

服务提供的主要操作：**infer进行版面解析**，请求地址为 POST /layout-parsing

#### 请求参数说明
|名称|参数|类型|含义|是否必填|
|---|---|---|---|---|
|输入文件|file|string|服务器可访问的图像文件或PDF文件的URL，或上述类型文件内容的Base64编码结果。默认对于超过10页的PDF文件，只有前10页的内容会被处理。<br/>要解除页数限制，请在产线配置文件中添加以下配置：<br/>Serving:<br/>  extra:<br/>    max_num_input_imgs: null|是|
|文件类型|fileType|integer｜null|文件类型。0表示PDF文件，1表示图像文件。若请求体无此属性，则将根据URL推断文件类型。|否|
|图片方向矫正|useDocOrientationClassify|boolean｜null|是否在推理时使用文本图像方向矫正模块，开启后，可以自动识别并矫正 0°、90°、180°、270°的图片。|否|
|图片扭曲矫正|useDocUnwarping|boolean｜null|是否在推理时使用文本图像矫正模块，开启后，可以自动矫正扭曲图片，例如褶皱、倾斜等情况。|否|
|版面分析|useLayoutDetection|boolean｜null|是否在推理时使用版面区域检测排序模块，开启后，可以自动检测文档中不同区域并排序。|否|
|图表识别|useChartRecognition|boolean｜null|是否在推理时使用图表解析模块，开启后，可以自动解析文档中的图表（如柱状图、饼图等）并转换为表格形式，方便查看和编辑数据。|否|
|版面区域过滤强度|layoutThreshold|number｜object｜null|版面模型得分阈值。0-1 之间的任意浮点数。如果不设置，将使用产线初始化的该参数值，默认初始化为 0.5。|否|
|NMS后处理|layoutNms|boolean｜null|版面检测是否使用后处理NMS，开启后，会自动移除重复或高度重叠的区域框。|否|
|扩张系数|layoutUnclipRatio|number｜array｜object｜null|版面区域检测模型检测框的扩张系数。 任意大于 0 浮点数。如果不设置，将使用产线初始化的该参数值，默认初始化为 1.0。|否|
|版面区域检测的重叠框过滤方式|layoutMergeBboxesMode|string｜object｜null|• large，设置为large时，表示在模型输出的检测框中，对于互相重叠包含的检测框，只保留外部最大的框，删除重叠的内部框；<br/>• small，设置为small，表示在模型输出的检测框中，对于互相重叠包含的检测框，只保留内部被包含的小框，删除重叠的外部框；<br/>• union，不进行框的过滤处理，内外框都保留；<br/>如果不设置，将使用产线初始化的该参数值，默认初始化为large。|否|
|prompt类型设置|promptLabel|string｜null|VL模型的 prompt 类型设置，当且仅当 useLayoutDetection=False 时生效。|否|
|重复抑制强度|repetitionPenalty|number｜null|结果中出现重复文字、重复表格内容时，可适当调高。|否|
|识别稳定性|temperature|number｜null|结果不稳定或出现明显幻觉时调低，漏识别或者重复较多时可略微调高。|否|
|结果可信范围|topP|number｜null|结果发散、不够可信时可适当调低，让模型更保守。|否|
|最小图像尺寸|minPixels|number｜null|输入图片太小、文字看不清时可适当调高，一般无需调整。|否|
|最大图像尺寸|maxPixels|number｜null|输入图片特别大、处理变慢或显存压力较大时可适当调低。|否|
|公式编号展示|showFormulaNumber|boolean|输出的 Markdown 文本中是否包含公式编号。|否|
|Markdown 美化|prettifyMarkdown|boolean|是否输出美化后的 Markdown 文本。|否|
|可视化|visualize|boolean｜null|支持返回可视化结果图及处理过程中的中间图像。开启此功能后，将增加结果返回时间。<br/>• 传入 true：返回图像。<br/>• 传入 false：不返回图像。<br/>• 若请求体中未提供该参数或传入 null：遵循产线配置文件Serving.visualize 的设置。<br/><br/>例如，在产线配置文件中添加如下字段：<br/>Serving:<br/>  visualize: False<br/>将默认不返回图像，通过请求体中的visualize参数可以覆盖默认行为。如果请求体和配置文件中均未设置（或请求体传入null、配置文件中未设置），则默认返回图像。|否|

#### 成功响应体result属性
|名称|类型|含义|
|---|---|---|
|layoutParsingResults|array|版面解析结果。数组长度为1（对于图像输入）或实际处理的文档页数（对于PDF输入）。对于PDF输入，数组中的每个元素依次表示PDF文件中实际处理的每一页的结果。|
|dataInfo|object|输入数据信息。|

#### layoutParsingResults元素属性
|名称|类型|含义|
|---|---|---|
|prunedResult|object|对象的 predict 方法生成结果的 JSON 表示中 res 字段的简化版本，其中去除了 input_path 和 page_index 字段。|
|markdown|object|Markdown结果。|
|outputImages|object｜null|参见预测结果的 img 属性说明。图像为JPEG格式，使用Base64编码。|
|inputImage|string｜null|输入图像。图像为JPEG格式，使用Base64编码。|

#### markdown对象属性
|名称|类型|含义|
|---|---|---|
|text|string|Markdown文本。|
|images|object|Markdown图片相对路径和Base64编码图像的键值对。|
|isStart|boolean|当前页面第一个元素是否为段开始。|
|isEnd|boolean|当前页面最后一个元素是否为段结束。|

#### 调用示范
##### 1. 同步解析
```python
# Please make sure the requests library is installed
# pip install requests
import base64
import os
import requests

API_URL = "https://481axdofv94df0d9.aistudio-app.com/layout-parsing"
TOKEN = "d539a70eceaaf2cf6101167ee25071db5aa23c2d"

file_path = "<local file path>"

with open(file_path, "rb") as file:
    file_bytes = file.read()
    file_data = base64.b64encode(file_bytes).decode("ascii")

headers = {
    "Authorization": f"token {TOKEN}",
    "Content-Type": "application/json"
}

required_payload = {
    "file": file_data,
    "fileType": <file type>,  # For PDF documents, set `fileType` to 0; for images, set `fileType` to 1
}

optional_payload = {
    "useDocOrientationClassify": False,
    "useDocUnwarping": False,
    "useChartRecognition": False,
}

payload = {**required_payload, **optional_payload}

response = requests.post(API_URL, json=payload, headers=headers)
print(response.status_code)
assert response.status_code == 200
result = response.json()["result"]

output_dir = "output"
os.makedirs(output_dir, exist_ok=True)

for i, res in enumerate(result["layoutParsingResults"]):
    md_filename = os.path.join(output_dir, f"doc_{i}.md")
    with open(md_filename, "w", encoding="utf-8") as md_file:
        md_file.write(res["markdown"]["text"])
    print(f"Markdown document saved at {md_filename}")
    for img_path, img in res["markdown"]["images"].items():
        full_img_path = os.path.join(output_dir, img_path)
        os.makedirs(os.path.dirname(full_img_path), exist_ok=True)
        img_bytes = requests.get(img).content
        with open(full_img_path, "wb") as img_file:
            img_file.write(img_bytes)
        print(f"Image saved to: {full_img_path}")
    for img_name, img in res["outputImages"].items():
        img_response = requests.get(img)
        if img_response.status_code == 200:
            # Save image to local
            filename = os.path.join(output_dir, f"{img_name}_{i}.jpg")
            with open(filename, "wb") as f:
                f.write(img_response.content)
            print(f"Image saved to: {filename}")
        else:
            print(f"Failed to download image, status code: {img_response.status_code}")
```

##### 2. 异步解析
```python
# Please make sure the requests library is installed
# pip install requests
import json
import os
import requests
import sys
import time

JOB_URL = "https://paddleocr.aistudio-app.com/api/v2/ocr/jobs"
TOKEN = "d539a70eceaaf2cf6101167ee25071db5aa23c2d"
MODEL = "PaddleOCR-VL"

file_path = "<local file path or file url>"

headers = {
    "Authorization": f"bearer {TOKEN}",
}

optional_payload = {
    "useDocOrientationClassify": False,
    "useDocUnwarping": False,
    "useChartRecognition": False,
}

print(f"Processing file: {file_path}")

if file_path.startswith("http"):
    # URL Mode
    headers["Content-Type"] = "application/json"
    payload = {
        "fileUrl": file_path,
        "model": MODEL,
        "optionalPayload": optional_payload
    }
    job_response = requests.post(JOB_URL, json=payload, headers=headers)
else:
    # Local File Mode
    if not os.path.exists(file_path):
        print(f"Error: File not found at {file_path}")
        sys.exit(1)
        
    data = {
        "model": MODEL,
        "optionalPayload": json.dumps(optional_payload)
    }
    
    with open(file_path, "rb") as f:
        files = {"file": f}
        job_response = requests.post(JOB_URL, headers=headers, data=data, files=files)

print(f"Response status: {job_response.status_code}")
if job_response.status_code != 200:
    print(f"Response content: {job_response.text}")

assert job_response.status_code == 200
jobId = job_response.json()["data"]["jobId"]
print(f"Job submitted successfully. job id: {jobId}")
print("Start polling for results")

jsonl_url = ""
while True:
    job_result_response = requests.get(f"{JOB_URL}/{jobId}", headers=headers)
    assert job_result_response.status_code == 200
    state = job_result_response.json()["data"]["state"]
    if state == 'pending':
        print("The current status of the job is pending")
    elif state == 'running':
        try:
            total_pages = job_result_response.json()['data']['extractProgress']['totalPages']
            extracted_pages = job_result_response.json()['data']['extractProgress']['extractedPages']
            print(f"The current status of the job is running, total pages: {total_pages}, extracted pages: {extracted_pages}")
        except KeyError:
             print("The current status of the job is running...")
    elif state == 'done':
        extracted_pages = job_result_response.json()['data']['extractProgress']['extractedPages']
        start_time = job_result_response.json()['data']['extractProgress']['startTime']
        end_time = job_result_response.json()['data']['extractProgress']['endTime']
        print(f"Job completed, successfully extracted pages: {extracted_pages}, start time: {start_time}, end time: {end_time}")
        jsonl_url = job_result_response.json()['data']['resultUrl']['jsonUrl']
        break
    elif state == "failed":
        error_msg = job_result_response.json()['data']['errorMsg']
        print(f"Job failed, failure reason：{error_msg}")
        sys.exit()

    time.sleep(5)

if jsonl_url:
    jsonl_response = requests.get(jsonl_url)
    jsonl_response.raise_for_status()
    lines = jsonl_response.text.strip().split('\n')
    output_dir = "output"
    os.makedirs(output_dir, exist_ok=True)
    page_num = 0
    for line_num, line in enumerate(lines, start=1):
        line = line.strip()
        if not line:
            continue
        result = json.loads(line)["result"]
        for i, res in enumerate(result["layoutParsingResults"]):
            md_filename = os.path.join(output_dir, f"doc_{page_num}.md")
            with open(md_filename, "w", encoding="utf-8") as md_file:
                md_file.write(res["markdown"]["text"])
            print(f"Markdown document saved at {md_filename}")
            for img_path, img in res["markdown"]["images"].items():
                full_img_path = os.path.join(output_dir, img_path)
                os.makedirs(os.path.dirname(full_img_path), exist_ok=True)
                img_bytes = requests.get(img).content
                with open(full_img_path, "wb") as img_file:
                    img_file.write(img_bytes)
                print(f"Image saved to: {full_img_path}")
            for img_name, img in res["outputImages"].items():
                img_response = requests.get(img)
                if img_response.status_code == 200:
                    # Save image to local
                    filename = os.path.join(output_dir, f"{img_name}_{page_num}.jpg")
                    with open(filename, "wb") as f:
                        f.write(img_response.content)
                    print(f"Image saved to: {filename}")
                else:
                    print(f"Failed to download image, status code: {img_response.status_code}")
            page_num += 1
```