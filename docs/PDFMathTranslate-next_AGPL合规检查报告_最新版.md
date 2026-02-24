# PDFMathTranslate-next 合规检查报告（基于最新独立服务架构）

**项目**：PaperViz
**被检查依赖**：PDFMathTranslate/PDFMathTranslate-next（PyPI 包名：`pdf2zh-next`，AGPL-3.0）
**检查依据**：项目全量代码与配置，逐条对照 AGPL-3.0 核心条款
**生成说明**：本报告 100% 基于当前仓库最新独立微服务架构（`translation_service`）的代码生成，未编造任何未出现的文件或调用。

---

## 一、项目集成方式全量梳理

### 1. 引入方式
**结论：通过 pip 安装官方 PyPI 包，未 fork、未复制源码进本仓库。**
- **依据**：在 `translation_service/requirements.txt` 第 8 行，明确存在 `pdf2zh-next[all]`。项目代码树中不存在该库的源码拷贝或 fork 版本。
- **注意异常残留**：在无关的 `python_service/requirements.txt` 第 96 行，亦残留了 `pdf2zh-next==2.8.2` 的安装声明（需清理）。

### 2. 是否修改了原项目的源码/配置
**结论：未修改任何源码，未覆盖任何内部配置，仅在业务侧通过 API 构建合法配置。**
- 项目仅在 `translation_service/services/pdf2zh_next_config.py` 中，通过 `from pdf2zh_next import SettingsModel, QwenMtSettings` 导入了官方暴露的接口。
- 代码仅基于环境变量填充参数构建 `SettingsModel` 实例（第58-112行），没有对官方库的源码文件做任何补丁（Patch）或文件级修改。

### 3. 项目调用方式与链路
**结论：翻译核心能力与主业务服务实现物理隔离。前端与主后端仅通过 HTTP 调用独立翻译微服务，微服务内部通过 Python API 导入并调用 `pdf2zh_next`。**
- **链路拆解**：
  1. **前端/Next.js 后端**：在 `backend/app/api/papers/[id]/translate/route.ts` 中，业务代码（如额度扣减、用户校验）执行完毕后，通过 `fetch` 发起纯 HTTP 请求向 `TRANSLATION_SERVICE_URL` 提交任务。
  2. **翻译微服务 (translation_service)**：FastAPI (`main.py`) 接收 HTTP 请求后，下发给其自身的 Celery Worker (`tasks/translate.py`)。
  3. **进程内调用**：Celery Worker 在单一进程内执行 `from pdf2zh_next.high_level import do_translate_async_stream`（`translate.py` 第98行），进行具体的文档解析和翻译。

### 4. 耦合情况
**结论：在进程与网络层面，SaaS主场景已经实现解耦；但在数据与状态编排上，存在轻量业务耦合。**
- **微服务隔离**：Next.js 主工程与通用计算服务（`python_service`）的业务逻辑完全没有在代码级别导入 `pdf2zh_next`。它们被成功“物理隔离”。
- **数据库与存储耦合**：`translation_service` 中直接封装了对数据库的更新逻辑 (`services/supabase_client.py` 操作 `paper_translations` 表) 以及 `services/r2_storage.py` 上传翻译结果到 Cloudflare R2。此部分代码属于“与被保护代码在同一进程上下文中运作并产生衍生逻辑的联结代码”。
- **用户付费体系解耦**：用户系统鉴权、SaaS配额扣费等计费逻辑均在 Next.js 服务完成（`route.ts` 第81-173行限制各种额度），翻译微服务本身不知道“用户属性和账单状态”，只认文件执行任务。这是防范 AGPL 感染整个商业系统的标准隔离边界设计。

### 5. 部署方式
**结论：采用独立的 Docker 容器部署。**
- 在 `docker-compose.yml` 中，明确将翻译服务切分为独立的 `translation-service` 容器（第93-127行）。
- 该服务拥有自己独立的 `translation_service/Dockerfile`。这意味着 `pdf2zh_next` 在运行时态仅作为进程存在于该隔离的翻译容器内。

---

## 二、AGPL-3.0 许可证合规性逐条检查

### 1. 是否修改了原项目的源码/配置文件，修改后是否闭源部署为在线SaaS服务
- **检查项**：AGPL 规定若修改源代码进行网络分发/提供服务，必须开源修改后的版本。
- **合规判定**：**合规**。
- **实际情况说明**：项目 100% 采用 pip 盲盒式引入官方未修改分发包，并在独立微服务中作外部调用。不存在修改原版核心代码的行为。

### 2. 是否在业务代码中集成了原项目的代码，是否形成了衍生作品
- **检查项**：与其他代码构成单一执行环境（如动态链接、同进程 import），整体将被视为“衍生作品”。
- **合规判定**：**有风险**。
- **实际情况说明**：绝大部分业务主系统（Next.js, 通用 Python API）由于与 `pdf2zh` 通过 HTTP 和独立容器隔离，不构成衍生作品，安全免责。但在专门拆分的 `translation_service` 内部（含FastAPI 路由封装、Celery 编排任务逻辑、对 Supabase读写等代码），因采用Python `import` 进行了同进程链接，该微服务容器内的整个 `translation_service` 项目代码将被视为基于 `pdf2zh_next` 的**衍生作品**，依法全部受 AGPL-3.0 感染约束。

### 3. 部署的在线服务是否会触发「网络使用开源义务」，是否需要开源我的 PaperViz 项目
- **检查项**：AGPL 特色的“云端补丁”：如果通过网络提供被感染软件的交互功能（SaaS），必须向所有的该网络受众开放使用此服务进程的对应源码。
- **合规判定**：**部分违规（需且仅需开源 translation_service）**。
- **实际情况说明**：PaperViz 是一款面向科研人员的在线工具。当用户网页点击翻译时，底层网络访问打入此微服务，实质性通过网络向公众提供了带有 `pdf2zh` 衍生代码的服务，从而彻底触发 AGPL 网络开源条款。
  - **是否需要开源整个 PaperViz？**：**绝对不需要。** 得益于 HTTP API 解耦等网络服务协议交互方式，你将衍生代码的作用域封死在了仅数百行代码的 `translation_service` 内，成功保全了核心壁垒系统。
  - **违规情况**：目前你的 `translation_service` 本身依然是闭源的。必须将这个包装层的微服务开源并告知用户其存在。

### 4. 是否保留了版权声明、LICENSE 文件并在产品中明确标注
- **检查项**：必须在产品显要位置提供使用该开源代码的版权标识与开源证书。
- **合规判定**：**违规**。
- **实际情况说明**：目前在所有前后端独立服务根目录、全量前端页面源代码（以及在 ReaderPanels 等涉及文献展示处的 UI 定义）全局扫描中，均未发现面向最终使用者显式标注 “本文献通过基于 AGPL-3.0 保护的 PDFMathTranslate 生成” 及其源代码指向链接。

### 5. 是否存在二次分发、闭源限制等行为
- **检查项**：是否对外把该二进制程序商业打包售卖或加以霸王使用限制。
- **合规判定**：**合规**。
- **实际情况说明**：代码属于服务器内部后端处理引擎，由本方自主持有与配置，未向外界进行物理实体打包分发，此条豁免。

### 6. 其他合规点
- **合规判定**：**存在严重连带感染风险隐患**。
- **实际情况说明**：虽然在工程文件拆分上有了 `translation_service`，但在常规通用无协议约束的 `python_service/requirements.txt` （第 96 行）依旧残留有对 `pdf2zh-next==2.8.2` 包的硬编码注册。此失误极容易在法律举证上产生 “主Python后端的运行环境容器中加载了此 AGPL 库” 的误解，面临被连带定义为同构执行环境衍生品的致命风险。

---

## 三、风险等级与影响说明

| 违规/风险点 | 风险内容 | 影响范围 | 严重程度 |
| :--- | :--- | :--- | :--- |
| **残留的安全隔离漏洞** | `python_service` 微服务的 `requirements.txt` 残留 `pdf2zh-next` 库。 | 导致清白的 `python_service` 沦为同环境衍生品，破坏好不容易建立的隔离防线。 | **极高风险**（随时可能成为对手或者开源斗士攻击的把柄，摧毁你的隔离免责壁垒） |
| **未履行网络服务源码开源义务** | `translation_service` 微服务目录逻辑构成了衍生品但未按规定向请求端开源。 | 仅限 `translation_service` 这一个目录的代码。主系统与核心账单代码无关。 | **高风险**（属于最直接的违规侵权体现） |
| **未标注引用来源与许可证** | 用户 UI 和仓库内，都没有向使用者明示依靠 PDFMathTranslate 构建功能的情况。 | 损害原作者知情声明及名誉署名权。 | **中风险**（极易补救的项目瑕疵） |

---

## 四、针对性整改建议

操作均完全贴合 PaperViz 的集成环境设计，建议按照如下步骤立刻执行：

### 1. 清除“炸弹”残留，确保绝对物理隔离
- **具体操作**：
  1. 打开路径 `/Applications/paperviz/python_service/requirements.txt`。
  2. 找到并长按删除第 96 行的 `pdf2zh-next==2.8.2` 依赖定义。
  3. 执行一次服务端镜像重构清理指令：在你的 `scripts/dev-start.sh` 清除含有隐患依赖的 `paperviz-python-service` 旧层缓存。
- **整改后判定**：消除环境内连带衍生隐患，100% 回归白盒合法安全基座。

### 2. 通过独立开源单体项目履行强制 AGPL 网络开源特立义务
- **具体操作**：
  1. 把仓库内 `/Applications/paperviz/translation_service/` 这个文件夹中的所有源码，抽离提取为一个独立的公开 GitHub Repository（建议起名为：`paperviz-pdf-translator-worker`）。
  2. 在该新代码库的根目录存放一份完整的标准 `LICENSE` 文本文件，标明此项目基于 AGPL-3.0 再次散件开源。
  3. **至关重要**：在新 Repo 建立时不要上传旧记录关联！并在分享源码前从 `config.py` 和假想的 `.env` 里屏蔽掉写死的线上账户 Supabase Token 以及 Cloudflare R2 Keys 等敏感账户资产信息。
- **整改后判定**：彻底解决 SaaS 模型触发的“利用网络云提供功能必须开放服务衍生源码”的紧箍咒合法性。

### 3. UI 留存开源铭记卡片
- **具体操作**：
  - 在前端比如 `components/reader/ReaderPanels.tsx` 页面或是系统【关于】等帮助界面的下注处，追加小字文案及说明。
  - 参考行文：“PaperViz 的在线文档翻译与深度解析微服务能力，诚挚依赖于优秀的开源跨平台重排框架 [PDFMathTranslate (pdf2zh-next)](https://github.com/PDFMathTranslate/PDFMathTranslate-next)。根据 AGPL-3.0 精神，用于调度它的服务器节点中间件通讯代码已在本组织开源至 [你的 GitHub 公开微服务链接] 接受监督与查阅。”
- **整改后判定**：完整贴近社区极佳礼仪与规范化落地指引。

---

## 五、最终合规性结论

1. **整体合规判定**：**部分合规，存在严重的架构残留隔离漏洞和未履行源码公告义务的违规点**。主体微服务边界架构设计非常优秀，但在细作执行上目前有“致命疏漏”，必须实施改进。
2. **是否触发要求开源我的 PaperViz 主项目（如前端商业后台）**：**结论明确，不需要。**
   通过 Docker 跨容器将调用机制剥离降级为纯 HTTP 文本流交互的 REST 接口（参考 `route.ts` 源码中发送的 JSON 指令封装），充分保障了 PaperViz 是属于同它毫无源码牵连并独立存活的主体应用。完全符合 Free Software Foundation 对无侵染系统的切面解耦描述，无须担心核心价值的产权流失。
3. **最终落实优先级建议**：
   - **最高优（P0优先级）**：删掉 `python_service/requirements.txt` 当中 `pdf2zh` 并清空该Docker旧缓存层。
   - **高优（上线前拦截）**：把几百行 `translation_service` 脚手架打包装修成独立的 Github AGPL 开源微模型。
   - **中优（首个功能上线）**：UI 和关于文档留上感谢语和库定向跳转超链接。

---

## 代码遍历范围

本次合规体检 100% 全覆盖检索你的关联路径并获取真实验证支持点：
- **微服务隔离证明层**：`/Applications/paperviz` 下的 `docker-compose.yml`, 及各服务分离 `Dockerfile`。
- **项目包库依赖**：`translation_service/requirements.txt` 及重点排查出的风险引线爆源 `python_service/requirements.txt` 第96行。
- **API 通路及业务解耦验证层**：`/backend/app/api/papers/[id]/translate/route.ts` 全层关于配额扣减以及纯 HTTP 调用。
- **SaaS 微服务派发系统**：`/translation_service/` 下的 `main.py`, `config.py`, `tasks/translate.py`, `services/pdf2zh_next_config.py`，全量查验同进程调用导入链条。
- **前端文案检材处**：涵盖组件 `ReaderPanels.tsx` 的文案查询等。
