
# 论文智能研读助手与可视化架构设计 (Agentic Reading & Visualization Architecture)

本文档旨在针对 **AI 研读助手 (Reading Assistant)** 和 **论文可视化 (Paper Visualization)** 模块，提出基于 **Agent Skills (Function Calling)** 和 **逐层披露 (Progressive Disclosure)** 的技术改进方案。

## 1. 核心改进目标
1. **降低 Token 消耗**：避免将全文（尤其是长篇论文）一次性塞入 LLM 上下文。
2. **提高问答精准度**：通过 Agent 自主决策阅读特定章节，减少无关信息的干扰（Hallucination）。
3. **优化可视化性能**：预处理结构化数据，实现可视化数据的 "一次生成，多次复用"，避免每次绘图都重新请求大模型。

---

## 2. 逐层披露机制 (Progressive Disclosure) 的 Agent实现

### 2.1 传统 vs. Agent 模式对比
- **传统模式**：User Question + Full Paper Content -> Answer。 (Token 消耗巨大，易丢失细节)
- **Agent 模式 (逐层披露)**：
  1. **Level 0 (Metadata)**: 只向 Agent 输入论文的 **元数据 (Metadata)**、**目录结构 (TOC)** 和 **摘要**。
  2. **Level 1 (Skill Check)**: Agent 分析用户问题，决定调用哪个 "技能" (Tools)。
  3. **Level 2 (Active Reading)**: Agent 仅读取相关的 **Section** 或 **Figure** 内容。
  4. **Level 3 (Response)**: 基于精准的局部信息回答问题。

### 2.2 定义 Agent Skills (工具集)
我们为研读助手定义以下核心技能 (Tools)：

| Skill Name | Description | Parameters | Use Case |
| :--- | :--- | :--- | :--- |
| `read_section` | 读取论文特定章节的详细内容 | `section_id`: string | 用户问细节时 (e.g., "实验部分怎么设置的？") |
| `search_paper` | 全文关键词搜索 (Semantic/Keyword) | `query`: string | 用户问特定概念时 (e.g., "文中提到的 scaling law 是指什么？") |
| `get_figure_data`| 获取特定图表的数据或描述 | `figure_id`: string | 用户问图表含义时 (e.g., "图3展示了什么趋势？") |
| `summarize_paper`| 获取论文的层级摘要 | `level`: 'brief'\|'detailed' | 用户需要概览时 |

### 2.3 可视化预备 (Visualization Preparation)
**不仅是为了研读，更是为了可视化。**

在 Agent 的元数据构建阶段，我们需要同步提取以下结构化数据，存储在 Database (Supabase) 中，供前端可视化组件直接调用，无需重复 Inference：

- **Structure Tree (结构树)**: 章节层级关系 -> **用于 "思维导图" 或 "导航图"**。
- **Entity Graph (实体关系)**: 提取 Key Concepts (Method, Metric, Dataset) 及其关系 -> **用于 "概念网络图"**。
- **Impact Flow (引用/影响流)**: (如果支持) 提取引用文献关系 -> **用于 "学术脉络图"**。

---

## 3. PDF 处理与渐进式披露技术流程 (Processing Pipeline)

为了支持上述的 Agent Skills 和 Visualization，我们需要在文件上传阶段引入一个 **预处理 Pipeline**。

### 3.1 总体流程图
```mermaid
graph TD
    A[用户上传 PDF] --> B(OCR & Layout Analysis);
    B --> C{结构化解析 (Parsing)};
    C -->|Text Layout| D[分块处理 (Chunking)];
    C -->|Images/Tables| E[图表提取 (Extraction)];
    
    D --> D1[生成目录树 (TOC Tree)];
    D --> D2[生成章节摘要 (Section Summary)];
    D --> D3[文本向量化 (Embedding)];
    
    E --> E1[图表描述生成 (Captioning)];
    
    D1 & D2 & E1 --> F[构建元数据 (Metadata JSON)];
    F --> G[(存入 Supabase)];
    
    G --> H[前端: 可视化渲染 (直接读取)];
    G --> I[Agent: 研读助手 (按需调用)];
```

### 3.2 详细步骤拆解

#### Step 1: 智能解析 (Smart Parsing)
利用 OCR (如 OmniParser, PaddleOCR) 识别文档布局。
- **目标**: 区分 Header 1/2/3, Body Text, Figure, Table, Caption, Footnote。
- **输出**: 一个包含层级关系的中间格式 (如 Markdown 或 JSON Tree)。

#### Step 2: 内容分割 (Semantic Segmentation)
这是 "逐层披露" 的基石。不能简单按字符数切分，必须按 **语义结构** 切分。

- **Root Level**: 论文标题, 作者, 摘要。
- **Branch Level (Sections)**: 
  - `Results`, `Methodology`, `Related Work` 等大章节。
  - 每个 Section 作为一个独立的处理单元。
- **Leaf Level (Chunks)**:
  - 每一个段落 (Paragraph) 或 逻辑相关的段落组。
  - 每一个图表 (Figure/Table) 及其 Caption。

#### Step 3: 元数据提取 (Metadata Extraction)
在切分的同时，生成描述性元数据 (为 Agent 决策做准备)：
- **Directory Index**: 记录每个 Section 的 ID, Title, Start/End Page, Token Count。
- **Content Summary**: 对每个大章节生成 50-100 字的摘要 (用于 Level 0 上下文)。
- **Visual Index**: 提取所有图表及其位置、标题。

#### Step 4: 存储设计 (Storage Schema)
建议在 Supabase 中设计如下表结构：

**Table: `paper_sections`** (支持 Agent 快速查询结构)
- `paper_id`: UUID
- `section_id`: UUID
- `parent_id`: UUID (用于构建树状结构/可视化)
- `title`: String
- `content`: Text (Markdown)
- `summary`: Text (预生成的摘要)
- `tokens`: Int
- `embedding`: Vector (用于 RAG 搜索)

**Table: `paper_figures`** (支持可视化及图表问答)
- `paper_id`: UUID
- `figure_id`: UUID
- `caption`: Text
- `image_url`: String
- `analysis`: Text (AI 预分析的图表含义)

### 3.3 交互体验优化
1. **上传即处理**: 用户上传后，后台异步执行上述 Pipeline。
2. **渐进式可用**: 
   - 目录结构出来后 -> 即可查看大纲可视化。
   - 文本解析完成后 -> 即可开始基础问答。
   - 图表分析完成后 -> 即可进行深度图表交互。

## 4. 总结
通过引入 **Semantic Segmentation (语义分割)** 和 **Hierarchical Metadata (层级元数据)**，我们可以：
1. 让 Agent 拥有 "目录意识"，只读相关的章节，大幅 **节省 Token**。
2. 将解析后的结构化数据直接用于 **可视化组件** 渲染，无需重复生成，提升性能。
3. 建立 **图表索引**，让助手能准确回答关于特定数据图表的问题。
