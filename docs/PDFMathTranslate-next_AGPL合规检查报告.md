# PDFMathTranslate-next 合规检查报告（AGPL-3.0）

**项目**：PaperViz  
**被检查依赖**：PDFMathTranslate/PDFMathTranslate-next（PyPI 包名：`pdf2zh-next`，AGPL-3.0）  
**检查依据**：项目全量代码与配置，逐条对照 AGPL-3.0 核心条款  
**生成说明**：本报告 100% 基于当前仓库真实代码生成，未编造任何未出现的文件或调用。

---

## 一、项目集成方式全量梳理

### 1. 引入方式

**结论：通过 pip 安装官方 PyPI 包，未 fork、未把源码复制进本仓库。**

- **依据**：
  - `python_service/requirements.txt` 第 4 行：`pdf2zh-next[all]`，无版本 pin，无本地路径。
  - 项目中**不存在** `pdf2zh_next` 或 `PDFMathTranslate-next` 的源码目录、git submodule 或 vendored 拷贝。
- 即：翻译能力来自「在 Python 环境中 pip install 的 pdf2zh-next 包」，未对 PDFMathTranslate-next 仓库做 fork 或拷贝进本仓。

### 2. 是否修改了该项目的源码/配置

**结论：未修改。项目中没有任何一条对 pdf2zh_next 包内文件的修改或覆盖。**

- 本仓仅包含：
  - **自研代码**：`python_service/` 下 FastAPI/Celery、`tasks/translate.py`、`services/pdf2zh_next_config.py`、`config.py` 等；
  - **配置与编排**：环境变量、Docker、Supabase 迁移等。
- `pdf2zh_next_config.py` 仅是**调用方**：从 `pdf2zh_next` 包 `import` 其公开 API（如 `SettingsModel`、`do_translate_async_stream`），并基于环境变量拼装参数，**没有**改任何 pdf2zh_next 包内源码或配置文件。
- **逐条结论**：无需列出「修改的文件」，因为**没有**对 PDFMathTranslate-next 任何源码或配置的修改。

### 3. 项目调用方式与调用链路

**结论：业务代码不直接 import pdf2zh_next；仅 Python 翻译服务在进程内 import 并调用其 Python API。前端与 Next.js 只通过 HTTP 调用 Python 服务。**

- **调用链路（与代码一致）**：
  1. **前端** → `lib/api.ts` 的 `translatePaper` / `getTranslationStatus` → 请求 **Next.js 后端** `POST/GET /api/papers/[id]/translate`（见 `backend/app/api/papers/[id]/translate/route.ts`）。
  2. **Next.js** 使用 `PYTHON_SERVICE_URL` 向 **Python 服务** 发 HTTP 请求：
     - 提交任务：`POST ${PYTHON_SERVICE_URL}/translate`（route.ts 第 112 行）；
     - 查询状态：前端 GET 翻译状态时，Next.js 直接查 Supabase 的 `paper_translations`（route.ts 第 188–198 行），不经过 Python 查状态。
  3. **Python 服务**（FastAPI）在 `main.py` 中接收 `/translate`，将任务交给 **Celery**：`translate_paper_task.delay(...)`（main.py 第 161–165 行）。
  4. **Celery Worker**（与 FastAPI 同属 `python_service`，同一镜像、同一进程类型）执行 `tasks/translate.py` 中的 `translate_paper_task`：
     - 从 R2 下载 PDF；
     - 在**同一进程内**执行：`from pdf2zh_next.high_level import do_translate_async_stream`，并用 `services/pdf2zh_next_config.build_settings()` 拼好的 `SettingsModel` 调用 `do_translate_async_stream(settings, input_pdf_path)`（translate.py 第 96、102 行）；
     - 将结果上传回 R2，并写回 Supabase `paper_translations`。
- **小结**：
  - **唯一**对 pdf2zh_next 的「代码级」调用发生在 **Python 服务（Celery worker）内部**：import 其模块并调用其异步流式接口。
  - Next.js、前端、Supabase 仅通过 HTTP/数据库与「翻译编排」交互，**没有** import 或链接 pdf2zh_next。

### 4. 与各业务模块的耦合情况

**结论：与用户系统、付费体系、论文管理、Supabase、R2 存在「业务流程与数据」上的耦合，但均为「通过接口/数据」的耦合，不是把 pdf2zh_next 与这些系统「编译/链接成一份二进制」。**

- **用户系统**：Next.js 的 `route.ts` 在 POST/GET 翻译前用 `getUserId(request)` 校验 JWT，并只允许访问 `user_id` 属于自己的 `papers`（route.ts 第 39–41、57–62、182–184 行）。翻译服务本身不处理用户身份，只认 `paper_id` 和 `file_url`。
- **付费体系**：代码中未发现与订阅/付费逻辑的直接耦合；翻译是否对用户可见由前端与 Next.js 的权限控制决定，Python 服务不读付费状态。
- **论文管理与 Supabase**：
  - Next.js 从 `papers` 表取 `file_url` 传给 Python（route.ts 第 58–62、116 行）；
  - Python 侧通过 `services/supabase_client.py` 对 `paper_translations` 做 upsert/状态更新/失败标记（translate.py 中多处 `upsert_translation`、`mark_failed`）。即：**同一业务流程**中，先调 pdf2zh_next 做翻译，再把结果与状态写入 Supabase，属于「编排层」耦合，不是 pdf2zh_next 与 Supabase 的代码级链接。
- **R2 存储**：Celery 任务用 `services/r2_storage.py` 的 `download_pdf`/`upload_pdf` 取原文、存译稿（translate.py 第 206、269–270 行）。同样为「同一进程内先调 pdf2zh_next，再调 R2」的编排关系，R2 与 pdf2zh_next 无共同源码或二进制链接。
- **总结**：耦合体现在「谁在什么时机调翻译、写哪张表、存哪个 R2 key」，**没有**把 PDFMathTranslate-next 的代码与用户/付费/论文/Supabase/R2 的代码合并成一份衍生作品；与 pdf2zh_next 形成「基于同一程序」关系的，仅是 **python_service（含 Celery worker）** 这一部分。

### 5. 部署方式

**结论：翻译服务与主项目在同一 Docker Compose 中，以独立容器运行；pdf2zh_next 与 Python 翻译服务同容器、同进程。**

- `docker-compose.yml` 定义三个服务：`backend`（Next.js）、`python-service`（FastAPI + Celery worker）、`redis`。
- `python_service/Dockerfile` 同一镜像内：安装 `requirements.txt`（含 `pdf2zh-next[all]`）、创建 `/tmp/pdf2zh_next`、启动 FastAPI + Celery（`start.sh`）。即：**pdf2zh_next 仅运行在 `python-service` 容器内**，与 Next.js 不同容器；Next.js 通过 `PYTHON_SERVICE_URL`（如 `http://python-service:8000`）访问翻译接口。
- 卷 `pdf2zh-work:/tmp/pdf2zh_next` 仅用于翻译临时工作目录，不改变「谁在跑 pdf2zh_next」的边界。

---

## 二、AGPL-3.0 许可证合规性逐条检查

（以下每条均包含：检查项、合规判定、实际情况说明；表述尽量大白话。）

### 1. 是否修改了原项目源码/配置，并闭源部署为在线服务

- **检查项**：若修改了 PDFMathTranslate-next 的源码或配置，并以闭源方式对外提供网络服务，则易违反 AGPL 的「修改后需提供对应源码」等义务。
- **合规判定**：**合规**。
- **实际情况**：未修改原项目任何文件。引入方式为 pip 安装未改动的 `pdf2zh-next` 包；本仓仅包含调用其公开 API 的编排代码（如 `pdf2zh_next_config.py`、`tasks/translate.py`），无对包内文件的 patch 或覆盖。

### 2. 是否在业务代码中集成原项目代码，是否形成衍生作品

- **检查项**：若将 AGPL 程序的代码与自有代码「结合」成一部作品（例如同一进程内 import 并调用），通常会被视为基于该程序的「衍生作品」，从而整部结合后的作品受 AGPL 约束。
- **合规判定**：**有风险**（见第三节风险等级）。
- **实际情况**：在 **Python 翻译服务（Celery worker）** 中，通过 `import pdf2zh_next` 和 `do_translate_async_stream(...)` 在**同一进程**内执行翻译。法律上通常将「动态链接/导入并同进程运行」视为与 AGPL 程序的「结合」，因此 **python_service 中与翻译相关的这部分（含调用 pdf2zh_next 的代码）** 可能被认定为基于 PDFMathTranslate-next 的衍生作品；Next.js 与前端仅通过 HTTP 调用，未与 pdf2zh_next 链接，一般不视为该衍生作品的一部分。

### 3. 部署的在线服务是否触发「网络使用」开源义务，是否需开源整个 PaperViz

- **检查项**：AGPL-3.0 规定，若你「修改」了受保护程序，或向用户提供「基于该程序」的版本，并通过网络与用户交互使用，则需向使用该网络服务的用户提供「对应源码」。
- **合规判定**：**部分合规 / 有风险**。
- **实际情况**：
  - 未修改 pdf2zh_next，故无「修改后的程序」需提供源码的问题。
  - 但「基于该程序」的作品：若将 **python_service（含对 pdf2zh_next 的 import 与调用）** 视为基于 PDFMathTranslate-next 的衍生作品，则你通过 SaaS 提供的「翻译服务」即属于「通过网络向用户提供该作品」。此时 AGPL 要求你向**使用该网络服务的用户**提供该衍生作品的**对应源码**。通常需提供的是：**该衍生作品**的源码（即至少包含：你的 python_service 中与翻译相关的代码 + 使用的 pdf2zh_next 的对应源码），而**不必然**要求你因 AGPL 而开源与 pdf2zh_next 无链接关系的 Next.js 前端/后端；但若你整项目已采用 AGPL，则整体开源会满足对「对应源码」的提供义务。
  - 结论：**是否必须开源「整个 PaperViz」** 取决于你是否把整项目视为一个作品以及是否整项目采用 AGPL；**仅就 pdf2zh_next 而言**，更明确的开源义务对象是「与 pdf2zh_next 结合运行的那部分服务（python_service 翻译相关）及其对应源码」。

### 4. 是否保留原项目版权声明、LICENSE，是否在产品中标注来源与许可证

- **检查项**：AGPL 要求保留版权声明与许可证，且不得暗示你拥有原项目权利；对再分发或网络提供时，通常需保留并传递许可证与版权信息。
- **合规判定**：**有风险（低）**。
- **实际情况**：
  - 项目根目录及 `python_service/` 下**未发现** LICENSE 文件或专门针对 PDFMathTranslate-next 的版权/许可证说明文件（本次遍历未在仓库内找到名为 LICENSE 的文件）。
  - 代码注释中有提及「PDFMathTranslate」「pdf2zh」等（如 route.ts、main.py、Dockerfile、迁移文件），但**未**在用户可见界面或部署包中明确写出「翻译能力来自 PDFMathTranslate-next，采用 AGPL-3.0」等字样。
  - pip 安装的 `pdf2zh-next` 包自身通常带其 LICENSE；若你未再分发其源码包，保留的是「安装到的环境」中的包内许可证，建议在**你的项目与产品**中显式保留并标注来源与许可证，以降低合规与法律风险。

### 5. 是否存在对原项目代码的二次分发、闭源限制等违反许可证的行为

- **检查项**：不得在再分发或提供网络服务时，删除或篡改原许可证、版权声明，或对原程序施加额外限制（如禁止商用、禁止再分发等）。
- **合规判定**：**合规**。
- **实际情况**：未对 pdf2zh_next 进行再分发（用户/部署环境通过 pip 从 PyPI 安装）；未在代码或文档中对 PDFMathTranslate-next 施加额外限制；未发现删除或篡改其许可证的行为。唯一缺失是「在你方项目与产品中未显式保留并标注其版权与许可证」（已归入第 4 条）。

### 6. 其他与 AGPL-3.0 相关的合规/违规点

- **检查项**：如专利授权、免责声明、源码提供方式与时间等。
- **合规判定**：**基本合规，建议补足提供方式说明**。
- **实际情况**：
  - 未发现对原项目专利声明的删改。
  - 若你方将「python_service 翻译相关 + pdf2zh_next」视为衍生作品并通过网络提供，建议在服务或文档中说明：用户如何获取该衍生作品的对应源码（例如：仓库地址、版本对应关系、构建说明），以满足 AGPL 对「通过网络使用」时的源码提供要求。
  - 项目采用 AGPL-3.0 的表述存在，但仓库内未发现根目录 LICENSE 文件；若你方确以 AGPL 发布 PaperViz，建议在仓库根目录放置 LICENSE 并注明适用范围，避免歧义。

---

## 三、风险等级与影响说明

| 风险等级 | 涉及检查项 | 风险内容 | 影响范围 | 严重程度 |
|----------|------------|----------|----------|----------|
| **中风险** | 第 2、3 条 | Python 翻译服务在进程内 import 并调用 pdf2zh_next，可能被认定为「基于该程序的衍生作品」；通过网络提供该服务时，需向使用该服务的用户提供该衍生作品的对应源码。 | 仅影响「与 pdf2zh_next 结合」的那部分（python_service 翻译相关）；若整项目已 AGPL 并开源，影响主要为需明确「对应源码」的提供方式与范围。 | 若不提供对应源码或未明确说明，存在被认定为违反 AGPL 的风险；若已整体开源并注明来源，可显著降低。 |
| **低风险** | 第 4、6 条 | 项目内未发现根目录 LICENSE 文件；未在产品/文档中明确标注「翻译来自 PDFMathTranslate-next，AGPL-3.0」及对应源码获取方式。 | 全项目形象与合规完整性；对实际「是否违反 AGPL」的影响小于第 2、3 条。 | 完善即可，不改变「是否形成衍生作品」的结论。 |

未发现**极高风险**（如直接修改原项目并闭源商用）或**高风险**（如明确闭源再分发、删除许可证）行为；主要风险集中在「衍生作品边界」与「网络使用时的源码提供与标注」。

---

## 四、针对性整改建议

（每项对应上文违规/风险点，可直接按步骤执行。）

### 1. 针对「衍生作品 + 网络使用」的源码提供义务（对应第二节第 2、3 条）

- **建议**：在满足 AGPL 的前提下，明确「对应源码」的范围和获取方式。
- **可执行步骤**：
  1. 在仓库根目录或 `docs/` 下增加一份说明（如 `THIRD_PARTY.md` 或在现有文档中增加一节），写明：
     - 本产品翻译功能使用了 [PDFMathTranslate/PDFMathTranslate-next](https://github.com/PDFMathTranslate/PDFMathTranslate-next)，其采用 AGPL-3.0；
     - 与 PDFMathTranslate-next 结合使用的代码位于本仓库的 `python_service/`（尤其 `tasks/translate.py`、`services/pdf2zh_next_config.py` 及依赖的 config、schemas 等）；
     - 用户可通过本仓库（及 tag/版本）获取上述对应源码；pdf2zh_next 的源码见其官方仓库及 PyPI 包内所含源码。
  2. 若整项目以 AGPL 开源：在 README 或上述文档中注明「本仓库在 AGPL-3.0 下开源，其中翻译服务部分与 PDFMathTranslate-next 结合使用，对应源码见本仓库及 PDFMathTranslate-next 官方仓库」。
  3. 若部署为 SaaS：在产品的「关于」「帮助」或「法律/开源」页面提供上述文档链接或等效说明，确保「使用该网络服务的用户」能够获知如何获取对应源码。
- **整改后判定**：在未修改 pdf2zh_next 的前提下，若你方已公开对应源码并明确提供方式，可视为满足 AGPL 对「网络使用」时的源码提供要求，**合规**。

### 2. 针对版权声明与许可证标注（对应第二节第 4、5、6 条）

- **建议**：在项目与产品中保留并标注 PDFMathTranslate-next 的版权与许可证。
- **可执行步骤**：
  1. 在仓库根目录添加 `LICENSE` 文件（若你方以 AGPL-3.0 发布 PaperViz），并在 README 中注明「本项目采用 AGPL-3.0」。
  2. 在 `python_service/README.md` 或 `docs/` 中增加「第三方组件」小节，写明：
     - 翻译引擎：PDFMathTranslate-next (pdf2zh-next)，许可证：AGPL-3.0，来源：https://github.com/PDFMathTranslate/PDFMathTranslate-next；
     - 本仓库未修改其源码，仅通过 PyPI 安装并调用其 API。
  3. 在应用内「设置」或「关于」中增加一行说明，例如：「全文翻译由 PDFMathTranslate-next（AGPL-3.0）提供技术支持」，并链到上述文档或官方仓库。
- **整改后判定**：满足保留版权与许可证、标注来源的要求，**合规**。

### 3. 可选：进一步降低「衍生作品」争议（非必须）

- **建议**：若希望从架构上弱化「与 pdf2zh_next 同进程结合」的观感，可考虑长期将翻译引擎拆成**独立进程/服务**，通过 HTTP 或消息队列调用，由该独立服务内部单独 import pdf2zh_next；这样「衍生作品」的边界会更清晰地限定在该独立服务内，但需评估运维与性能成本。当前集成方式下，完成上述 1、2 的标注与源码提供后，通常即可满足 AGPL 的合规预期。

---

## 五、最终合规性结论

### 1. 整体合规判定

- **当前集成方式**：**部分合规**。
  - 未修改 PDFMathTranslate-next 源码、未对其进行不当再分发或施加限制，这些方面**合规**。
  - 在 Python 服务中进程内调用 pdf2zh_next，存在被认定为「基于该程序的衍生作品」的**中风险**；若通过网络提供该服务却未明确提供对应源码与标注，则存在**不合规**风险。完善「对应源码」的提供与标注后，可达到**合规**。

### 2. 是否触发 AGPL-3.0 的开源义务，是否需要开源整个 PaperViz

- **触发情况**：若将「python_service 中与 pdf2zh_next 结合运行的部分」视为衍生作品，则你通过 SaaS 提供该翻译功能时，已触发 AGPL 的「网络使用」条款，需向使用该服务的用户提供**该衍生作品**的对应源码。
- **是否必须开源「整个 PaperViz」**：
  - 仅就 **PDFMathTranslate-next 的 AGPL** 而言，义务对象是「与该程序结合形成的衍生作品」的源码，即至少包含：调用并运行 pdf2zh_next 的那部分（python_service 翻译相关）+ pdf2zh_next 自身对应源码；**不必然**要求你因 pdf2zh_next 而开源与它无链接关系的 Next.js/前端。
  - 若你方**整体**采用 AGPL-3.0 并已开源整个 PaperViz，则整仓开源本身可以满足对「对应源码」的提供，无需因 pdf2zh_next 再额外「多开源」一块；但仍需在产品与文档中**明确标注** PDFMathTranslate-next 的来源与许可证，并说明用户如何获取对应源码（本仓 + 其官方仓库）。

### 3. 合规落地优先级建议

1. **高**：在仓库与产品中补充「对应源码」的说明与获取方式（第三节中风险对应的整改 1），并保留/标注 PDFMathTranslate-next 的版权与 AGPL-3.0（整改 2）。
2. **中**：在仓库根目录添加 LICENSE（若确以 AGPL 发布），并在 README 中写明项目许可证及第三方翻译组件说明。
3. **低**：在应用内「关于」等处增加对 PDFMathTranslate-next 的可见标注，便于用户与审计方确认合规。

---

## 代码遍历范围（本次检查覆盖）

以下为本次合规检查实际遍历的路径与核心文件，确保全量覆盖与 PDFMathTranslate-next / pdf2zh 相关的集成点。

### 已遍历目录与文件

- **根目录**：`package.json`、`.env.example`、`docker-compose.yml`、`docker-compose.prod.yml`
- **backend**：`app/api/papers/[id]/translate/route.ts`、`app/api/papers/[id]/translate/cancel/route.ts`、`lib/env.ts`、`.env.example`、`.env.development`、`.env.production`
- **python_service**：`main.py`、`config.py`、`celery_app.py`、`requirements.txt`、`Dockerfile`、`start.sh`、`.env.example`、`.env.development`、`.env.production`；`tasks/translate.py`、`services/pdf2zh_next_config.py`、`services/__init__.py`、`services/supabase_client.py`、`services/r2_storage.py`；`schemas/translate.py`
- **前端与 API**：`lib/api.ts`、`components/reader/ReaderPanels.tsx`
- **数据库**：`supabase/migrations/006_refactor_translation_for_pdf2zh.sql`、`supabase/migrations/007_update_status_check_constraint.sql`
- **文档**：`docs/PaperViz技术梳理与上线前排查文档.md`、`docs/PaperViz环境配置摸底报告.md`
- **检索方式**：对全仓进行 `PDFMathTranslate|pdf2zh|pdf2zh-next` 的 grep，并针对命中文件与相关调用链进行逐行阅读与归纳；确认仓库内**未**包含 `pdf2zh_next` 源码目录、submodule 或 LICENSE 文件。

以上范围覆盖了当前项目中与 PDFMathTranslate-next 相关的全部集成、配置与调用路径；结论与建议均基于上述真实代码与配置得出。
