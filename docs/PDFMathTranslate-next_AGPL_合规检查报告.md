# PaperViz 项目 — PDFMathTranslate-next (AGPL-3.0) 合规性检查报告

**检查日期**：2026-02-18  
**项目**：PaperViz  
**依赖项目**：PDFMathTranslate-next（PyPI 包 `pdf2zh-next`，许可证 AGPL-3.0）  
**检查范围**：全量代码遍历后的合规性分析

---

## 一、项目集成方式全量梳理

### 1.1 引入方式

| 项目 | 说明 |
|------|------|
| **引入方式** | **pip 安装官方 PyPI 包**，未 fork、未复制源码到项目中 |
| **依赖声明位置** | `python_service/requirements.txt` 第 4 行：`pdf2zh-next[all]` |
| **安装命令** | `pip install -r requirements.txt`（在 Dockerfile 与本地开发中执行） |

**代码依据**：
```4:4:python_service/requirements.txt
pdf2zh-next[all]
```

项目中不存在 `pdf2zh_next` 或 `PDFMathTranslate` 的源码目录或拷贝，仅在 `requirements.txt` 中声明依赖。

---

### 1.2 是否修改了该项目的源码/配置文件

| 检查结果 | 说明 |
|----------|------|
| **未修改** | 未对 PDFMathTranslate-next / pdf2zh-next 的任何源码或配置文件进行修改 |

**依据**：
- 项目内未发现 `pdf2zh_next`、`PDFMathTranslate` 等包或模块的源码
- 仅通过 pip 安装并使用官方包，无 patch、无二次封装其内部逻辑

---

### 1.3 项目调用方式与调用链路

| 层级 | 调用方式 | 是否直接 import pdf2zh_next |
|------|----------|-----------------------------|
| 前端 (Vite/React) | 调用 Next.js API | ❌ 否 |
| Next.js 后端 | HTTP 转发到 Python 服务 | ❌ 否 |
| Python FastAPI | 接收请求、下发 Celery 任务 | ❌ 否（main.py 仅 `import pdf2zh_next` 做健康检查） |
| Celery Worker | 执行翻译任务 | ✅ **是**，直接 import 并调用 |

**完整调用链路**：

1. **前端** → `POST /api/papers/[id]/translate`（通过 `lib/api.ts` 的 `translatePaper`）
2. **Next.js** → `backend/app/api/papers/[id]/translate/route.ts` → `fetch(PYTHON_SERVICE_URL/translate)`
3. **Python FastAPI** → `main.py` 的 `start_translation` → `translate_paper_task.delay(...)`
4. **Celery Worker** → `tasks/translate.py` 的 `translate_paper_task`：
   - `from pdf2zh_next.high_level import do_translate_async_stream`
   - `async for event in do_translate_async_stream(settings, input_pdf_path)`

**相关代码**：
```96:102:python_service/tasks/translate.py
    from pdf2zh_next.high_level import do_translate_async_stream
    ...
    async for event in do_translate_async_stream(settings, input_pdf_path):
```

```12:20:python_service/services/pdf2zh_next_config.py
from pdf2zh_next import (
    BasicSettings,
    OpenAISettings,
    PDFSettings,
    QwenMtSettings,
    SettingsModel,
    TranslationSettings,
)
```

**结论**：Python 翻译服务通过 **进程内 import** 调用 pdf2zh_next，而不是通过独立的 HTTP/进程调用。

---

### 1.4 耦合情况

| 耦合对象 | 耦合方式 | 具体体现 |
|----------|----------|----------|
| **pdf2zh_next** | **代码级耦合** | `tasks/translate.py` 和 `services/pdf2zh_next_config.py` 直接 import 并调用 pdf2zh_next 的 API |
| **Supabase** | 业务耦合 | `paper_translations` 表存翻译状态、进度、`translated_pdf_url`；`upsert_translation`、`mark_failed` 等在翻译流程中读写 |
| **Cloudflare R2** | 业务耦合 | 下载原文 PDF、上传翻译 PDF；key 格式 `papers/{paperId}/translated_{mode}.pdf` |
| **用户系统** | 业务耦合 | 论文归属用户、翻译任务按 paper_id 关联，但翻译 API 当前未校验「当前用户是否拥有该 paper」 |
| **付费体系** | 无直接耦合 | 翻译逻辑未与付费/订阅做代码级绑定 |

**相关文件**：
- `python_service/tasks/translate.py`：调用 `download_pdf`、`do_translate_async_stream`、`upload_pdf`、`upsert_translation`
- `python_service/services/pdf2zh_next_config.py`：构建 pdf2zh_next 的 `SettingsModel`
- `python_service/services/supabase_client.py`：读写 `paper_translations`
- `python_service/services/r2_storage.py`：R2 下载/上传

---

### 1.5 部署方式

| 项目 | 说明 |
|------|------|
| **部署形态** | Python 翻译服务与 pdf2zh_next **同一容器、同一进程** |
| **容器** | `python-service`（docker-compose.yml）内运行 FastAPI + Celery Worker |
| **pdf2zh_next** | 作为 pip 包安装在 `python-service` 镜像内，无独立容器 |
| **工作目录** | `/tmp/pdf2zh_next` 通过 Docker volume `pdf2zh-work` 挂载 |

**依据**：
```4:5:docker-compose.yml
# pdf2zh_next 2.0 现在直接运行在 python-service 内部
```

```45:47:docker-compose.yml
  # ─── 2. Python 翻译编排服务 (FastAPI + Celery Worker) ──
  #     pdf2zh_next 2.0 通过 Python API 直接在 Worker 内运行
  python-service:
```

---

## 二、AGPL-3.0 许可证合规性逐条检查

### 检查项 1：是否修改了原项目的源码/配置文件，修改后是否闭源部署为在线 SaaS 服务

| 项目 | 结论 |
|------|------|
| **合规判定** | ✅ **合规** |
| **实际情况** | 未修改 pdf2zh-next 的源码或配置文件；仅通过 pip 安装官方包，未进行任何 patch 或二次开发。 |

---

### 检查项 2：是否在业务代码中集成了原项目的代码，是否形成了衍生作品

| 项目 | 结论 |
|------|------|
| **合规判定** | ⚠️ **有风险** |
| **实际情况** | `python_service` 通过 `import pdf2zh_next` 与 pdf2zh_next 形成 **动态链接/组合作品**。在 GPL/AGPL 的通常解释下，调用 AGPL 库的程序会被视为「基于该程序的衍生作品」，需整体遵守 AGPL。因此，至少 `python_service` 部分（包含调用 pdf2zh 的代码）构成与 AGPL 代码的组合作品。 |

---

### 检查项 3：部署的在线服务是否会触发 AGPL-3.0 的「网络使用开源义务」，是否需要开源整个 PaperViz 项目

| 项目 | 结论 |
|------|------|
| **合规判定** | ⚠️ **有风险**（视法律解释而定） |
| **实际情况** | AGPL 第 13 条规定：若通过网络向用户提供「修改后的程序」的服务，必须向使用该服务的用户提供对应源码。当前 PaperViz 以闭源 SaaS 形式部署，且未向用户提供任何源码。争议点在于：① 仅「使用」未修改的 AGPL 库是否构成「修改后的程序」；② 若构成组合作品，需开源的边界是仅 python_service，还是整个 PaperViz。保守解释下，提供翻译服务的 python_service 很可能被视为基于 pdf2zh_next 的衍生作品，从而触发 AGPL 第 13 条的源码提供义务。 |

---

### 检查项 4：是否保留了原项目的版权声明、LICENSE 文件，是否在产品中明确标注原项目的来源与许可证信息

| 项目 | 结论 |
|------|------|
| **合规判定** | ❌ **不合规** |
| **实际情况** | ① 项目根目录无 `LICENSE` 文件；② 未在 UI、关于页、文档或部署包中标注 PDFMathTranslate-next 的来源、项目链接及 AGPL-3.0 许可证；③ `pip install pdf2zh-next` 会安装包自带的 LICENSE，但 PaperViz 自身未主动保留或展示。AGPL 要求保留版权声明和许可证信息，当前做法不符合此要求。 |

---

### 检查项 5：是否存在对原项目代码的二次分发、闭源限制等违反许可证的行为

| 项目 | 结论 |
|------|------|
| **合规判定** | ✅ **合规**（在「未修改源码」前提下） |
| **实际情况** | 未对 pdf2zh-next 进行二次分发，未附加闭源限制；通过 pip 从 PyPI 安装官方包，未篡改或重新打包。 |

---

### 检查项 6：其他与 AGPL-3.0 相关的合规/违规点

| 项目 | 结论 |
|------|------|
| **合规判定** | ⚠️ **有风险** |
| **实际情况** | ① 若将 python_service 视为基于 pdf2zh_next 的衍生作品，则其源码应在「分发」或「网络服务提供」时以 AGPL-3.0 形式提供，当前闭源部署存在合规争议；② 未提供「如何获取对应源码」的说明，不符合 AGPL 对用户知情权的要求；③ 项目未声明自身许可证，无法明确 PaperViz 与 AGPL 组件的许可关系。 |

---

## 三、风险等级与影响说明

| 风险等级 | 风险点 | 影响范围 | 严重程度 |
|----------|--------|----------|----------|
| **高风险** | 通过 import 与 pdf2zh_next 形成组合作品，且以闭源 SaaS 形式提供网络服务，未履行 AGPL 第 13 条的源码提供义务 | 至少覆盖 `python_service`；在激进解释下可能涉及整体架构 | 可能被认定为违规，存在被要求开源、整改或承担法律责任的风险 |
| **中风险** | 未在产品中标注 PDFMathTranslate-next 的来源、项目链接及 AGPL-3.0 许可证 | 版权声明与信息披露不足 | 不符合 AGPL 对「保留声明」的要求，易被指出合规瑕疵 |
| **中风险** | 项目无 LICENSE 文件，未明确自身及第三方组件的许可关系 | 整体项目许可状态不清晰 | 不利于合规自查和对外合作 |
| **低风险** | 未修改 pdf2zh-next 源码 | 降低「修改版程序」的争议 | 有利于主张「仅使用未修改的库」，但组合作品问题仍存在 |

---

## 四、针对性整改建议

### 4.1 高风险：网络服务与源码提供义务

**问题**：python_service 与 pdf2zh_next 形成组合作品，以 SaaS 形式提供翻译服务，但未提供对应源码。

**可选整改路径**：

| 方案 | 操作步骤 | 整改后合规性 |
|------|----------|--------------|
| **A. 履行 AGPL 义务（保守合规）** | 1) 将 `python_service` 以 AGPL-3.0 开源；2) 在官网/应用内提供「翻译功能基于 PDFMathTranslate-next (AGPL-3.0)，相关源码见 [仓库链接]」；3) 提供完整、可构建的源码及构建说明。 | 若完整履行第 13 条，可满足 AGPL 要求 |
| **B. 进程隔离（降低衍生作品风险）** | 1) 将 pdf2zh_next 部署为独立 HTTP 服务（如单独容器）；2) python_service 仅通过 HTTP 调用，不再 import pdf2zh_next；3) 两进程间仅传递 PDF URL 等数据。需评估性能和架构成本。 | 可能降低「组合作品」的认定风险，但并非绝对；AGPL 对「远程调用」的解释存在争议 |
| **C. 更换翻译引擎** | 选用非 AGPL 的翻译方案，彻底避免 AGPL 义务 | 完全避免 AGPL 合规风险 |

### 4.2 中风险：版权声明与信息披露

**问题**：未标注 PDFMathTranslate-next 的来源与许可证。

**整改步骤**（建议尽快落实）：

1. **关于/致谢页**  
   在应用的「关于」或「致谢」页增加：
   > 翻译功能基于 [PDFMathTranslate-next](https://github.com/PDFMathTranslate/PDFMathTranslate-next)（AGPL-3.0 许可证）。

2. **README / 文档**  
   在项目 README 或 `docs/` 中增加「第三方组件」小节，列出 pdf2zh-next 及许可证。

3. **部署包 / Docker 镜像**  
   在 `python_service` 的 Dockerfile 或启动说明中注明使用了 pdf2zh-next（AGPL-3.0）。

### 4.3 中风险：项目许可证不明确

**整改步骤**：

1. 在项目根目录添加 `LICENSE` 文件，明确 PaperViz 主体代码的许可证（如 MIT、Apache-2.0 等）。
2. 在 `README.md` 或 `docs/` 中说明：PaperViz 使用 PDFMathTranslate-next（AGPL-3.0），并注明该组件的许可义务。

### 4.4 低风险：依赖与版本记录

**建议**：在 `requirements.txt` 中固定版本，例如：
```
pdf2zh-next[all]==2.8.2
```
并保留 `pip freeze` 或 `pip-compile` 生成的锁文件，便于溯源和合规审查。

---

## 五、最终合规性结论

### 5.1 整体合规判定

| 结论 | 说明 |
|------|------|
| **部分合规** | 未修改 pdf2zh-next 源码、未二次分发，在「使用方式」上符合一般要求；但未履行 AGPL 对网络服务的源码提供义务，也未在产品中保留版权与许可证信息，存在明显合规缺口。 |

### 5.2 是否触发 AGPL-3.0 的开源义务

| 项目 | 结论 |
|------|------|
| **是否触发** | **很可能触发** |
| **理由** | python_service 通过 import 与 pdf2zh_next 形成组合作品，并以 SaaS 形式向用户提供翻译服务。在 AGPL 第 13 条及常见法律解释下，此类网络服务通常需要向用户提供对应源码。 |
| **需开源的范围** | 保守估计：至少包括 `python_service` 及其对 pdf2zh_next 的调用逻辑；激进解释下可能涉及整体架构，建议咨询专业法律意见。 |

### 5.3 合规落地优先级建议

| 优先级 | 行动 | 预计工作量 |
|--------|------|------------|
| **P0（高）** | 明确合规策略：选择「履行 AGPL 义务」或「进程隔离/更换引擎」并落地 | 中–高 |
| **P1（高）** | 在产品与文档中标注 PDFMathTranslate-next 来源及 AGPL-3.0 | 低 |
| **P2（中）** | 为项目添加 LICENSE 及第三方组件说明 | 低 |
| **P3（低）** | 固定 pdf2zh-next 版本并保留依赖锁文件 | 低 |

---

## 代码遍历范围

本次检查遍历的文件夹与核心文件如下，确保覆盖所有与 PDFMathTranslate-next / pdf2zh-next 相关的集成点：

| 目录/文件 | 说明 |
|-----------|------|
| `python_service/` | 翻译服务主逻辑 |
| `python_service/requirements.txt` | 依赖声明 |
| `python_service/main.py` | FastAPI、健康检查、任务下发 |
| `python_service/tasks/translate.py` | Celery 任务、pdf2zh_next 调用 |
| `python_service/services/pdf2zh_next_config.py` | pdf2zh_next 配置 |
| `python_service/services/__init__.py` | 导出 build_settings |
| `python_service/config.py` | 环境变量、PDF2ZH_ENGINE |
| `python_service/celery_app.py` | Celery 配置 |
| `python_service/schemas/translate.py` | 请求/响应模型 |
| `python_service/Dockerfile` | 镜像构建 |
| `backend/app/api/papers/[id]/translate/route.ts` | 翻译 API 路由 |
| `lib/api.ts` | 前端 API 封装 |
| `components/reader/ReaderPanels.tsx` | 翻译 UI、状态展示 |
| `docker-compose.yml` | 服务编排 |
| `supabase/migrations/006_refactor_translation_for_pdf2zh.sql` | 翻译表结构 |
| `supabase/migrations/007_update_status_check_constraint.sql` | 状态约束 |
| `docs/PaperViz技术梳理与上线前排查文档.md` | 技术文档 |
| 项目根目录 | LICENSE、README 等（当前缺失） |

---

*本报告基于上述代码遍历结果生成，仅供合规自查参考，不构成法律意见。涉及 AGPL 解释与合规策略的最终决策，建议咨询专业法律顾问。*
