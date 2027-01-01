# 隐私与数据位置 · Privacy & storage

[中文](#中文) · [English](#english)

## 中文

PaperViz 默认在本机阅读、检索、识别文字和整理笔记。离线词典与 OCR 模型随安装包提供。应用没有内置遥测、广告或自动反馈上传。操作系统的崩溃诊断取决于系统设置。

### 书库、备份和卸载

- 默认应用目录为 macOS 的 `~/Library/Application Support/PaperViz` 或 Windows 的 `%APPDATA%\PaperViz`。「设置 → 通用 → 打开目录」显示当前书库。默认书库位于应用目录下的 `Library/`。更换位置后，`location.json` 保存书库路径，旧目录保留。
- 书库内的 `originals/` 保存按 SHA-256 命名的 PDF 副本。`library.sqlite` 及其 WAL 文件可包含题录、位置、页面文字与坐标、标注、译文、对话、图像、便笺、修订和词句历史。设置、查询、选区、相邻原文和收藏也可能包含敏感信息。
- V0.0 的四个阅读工具只展示各自支持的内容。更换程序会保留旧书库。研发版留下的记录即使在当前界面不可见，也可能随书库副本转移。分享或移交设备前请检查备份范围。
- 书库、导出的 JSON 和「大书库备份」生成的文件夹均未另行加密。请保护系统账户，按需启用磁盘加密。通过「设置 → 通用 → 备份书库」生成副本，保存在书库外的私密位置。备份包含回收站及待采纳草稿，排除连接配置、密钥和接口共享选区。论文原文及曾引用该选段的笔记等仍可能含同样的文字。不要在程序运行时单独复制数据库。制作副本时，所选目录下的隐藏临时文件夹 `.pv-copy-…` 也有私密内容。断电可能留下未完成的副本，请勿将其用作正式备份。
- 书库写入失败时，便笺或会话的恢复副本可暂存在应用配置目录的浏览器本地存储中，按书库路径、论文和条目区分，可能包含图片和未发出的文字。若本地存储也不可写，临时内容仅在内存。看到提示后请在退出或换库前另存、核对或重试。这些恢复副本不随 JSON 或独立书库副本转移。
- 书桌主页的「继续阅读」显示最近阅读的论文题名和页码。共享屏幕时请留意这两项信息。「研究回顾」仅在主动打开时读取当前论文的近期会话和便笺，包括仍与该文关联、上次选中的跨篇便笺。预览显示已发问题或标题，草稿正文留在会话中。按页起草的问题会记录起草页。
- 卸载保留数据。清理前先备份并退出，核对现有和旧书库、应用目录及手动导出文件。请勿删除外部原件、笔记库或其他工具的资料。永久删除书库副本不能安全擦除数据库残留或其他备份。

### 模型会收到什么

- 检测安装情况会查找可执行文件。登录、查询用量或读取模型列表可能联网，不会附带论文。使用自备 API 时，点 **读取模型列表** 就可能将密钥发到所填地址，即使尚未保存。请先核对[地址和接口格式](docs/connect/README.zh-CN.md#本机模型与自备-api)。本机模型连接不附带 API 密钥。第三方客户端自行管理登录。
- 问答与翻译的默认模型、常用模型、工具授权及笔记库路径保存在应用目录的 `connections/`，切换书库后沿用。保存的 API 密钥通过 Electron safeStorage 加密。同一连接的问答和翻译共用地址、接口格式和密钥。更换地址或接口格式后需重新填写密钥。保存新连接或更换密钥会中止旧连接的请求，旧会话需重新选择模型。
- 研读助手会发送问题、所选范围和相关对话。全文范围使用各页索引文字。图表提问可发送当前图像、整页或框选区域及可用题注和相关原文。切换服务、模型或连接会分隔后续上下文。只调整推理档位会保留上下文。历史对话及会话的模型选择保存在本机书库，不含连接密钥。
- 全文和段落翻译会向翻译服务发送原文块及术语表。点击全文翻译后，Codex 等待索引完成，其他服务可能在其余页面仍在解析时收到当前页的第一批。全文任务可能并行发送多批，换篇或返回书桌后仍可能继续。暂停或取消无法撤回服务已收到的材料。双语透镜自动划词只查本机。主动请求模型或允许本次手动查询未命中时补译，会向翻译服务发送词句和最多 480 个相邻原文字符。系统词典行为由操作系统控制。清除未收藏记录不会删除收藏或已导出的 Markdown。
- 请仅使用可信的客户端和配置。即使程序在本机运行，也可能转发至远程模型、保留记录或执行已授权操作。服务可能计费。断开服务会停止应用内该服务的连接，服务商的账户、历史记录和外部副本仍需单独管理。

### CLI 与 MCP 的授权

接口默认关闭。启用后仅监听 `127.0.0.1`，每次启动更新端口和会话密钥。能读取 `connections/session.json` 的本机进程拥有相同权限。外部客户端可能转发内容或保留副本。

在「设置 → CLI · MCP」选择工具权限。新安装默认「仅分享选段」，工具可读取主动分享的原文及该篇题录，核对选段内的引文，打开该页，或给该篇提交待采纳草稿。撤销分享后这些操作停止。「全库题录」允许查阅全库题录、核对任意已索引页的已知引文、打开该页和提交草稿，即使没有分享选段也可使用。升级时已开启的旧版接口沿用全库题录权限。

**接口开关和范围随应用配置保留，每次启动都要重新分享选段。** 分享只在当前进程内保留一段。接口关闭时选好的文字，在本次退出前启用接口即可读取。默认仅含选段，在设置中预览并另行授权后才会附带前后各至多 150 个 UTF-16 代码单元。换选段、撤销分享、移入回收站、断开或退出会终止原分享。旧版保存在书库中的选区会在打开该库时清除。

「断开」还会关闭本机接口。撤销权限不会删除待采纳草稿、笔记和外部副本。带出处的待采纳稿会随书库备份保存页码、位置和校验摘要，恢复后可用本库原文重新核对。[切换书库前](docs/GUIDE.zh-CN.md#安全切换书库)建议先断开，以免全库权限沿用到新书库。

### Obsidian 与 Zotero

首次检测检查软件位置、Zotero 配置文件是否存在及 Obsidian 登记的库路径。进入连接步骤时，程序在本机检查目录和起始文件名，经本机接口读取 Zotero 个人集合列表。检测不授予写入权限。设置助手中确认自动配置会对已勾选的项目执行相应操作。两项都选时，笔记库可能在 Zotero 授权前就已建好。

单独选择目录不会启用同步。「预览同步范围」和「预览整理范围」在本机从当前书库生成预览，不读取目标笔记。开启后，当前书库已有和后续的标注、便笺（含归档）、图片、题录及课题会按论文写入所选目录的 `PaperViz/` 下。自动建库还会写入最近阅读页、可用的 Zotero 链接和模板，包含没有标注的论文，未批注的内置指南除外。旧版同步授权不会自动扩大。会话和查词记录不会整批写入。你引用到便笺的文字、采纳的回答和主动标注的译文属于便笺或标注内容，可能随之导出。请注意目标目录的共享和云同步设置。

自动同步在应用配置目录 `connections/reading-notes.sqlite` 记录文件位置与同步状态。替换文件前，会按书库、目标库和论文保留最近最多三份不同的完整旧稿，包括手写区。这些副本未另行加密，不随书库 JSON 导出。断开或更换目录会保留已写出的文件和本机记录。备份书库时请另存完整笔记库。回链可能包含原文引句，分享前请检查链接、图片和笔记。

Zotero 本机检索只读，确认后导入 PDF 副本。开启本机通信期间其他程序也可能访问 Zotero。集合选择与账户、服务器等可用标识保存在应用配置中。已关联的条目、集合和论文标识可随书库备份转移。

- 支持本机写入的 Zotero 10+ 可按提示授权创建集合。7–9 本机只读。选择网页写入后，程序向 `api.zotero.org` 发送个人文库读写密钥，核验同一账户，查询集合并按需创建。单次操作不保存 Zotero 密钥，网页密钥需在 Zotero 撤销。
- 双向同步单独授权。预览读取个人文库题录和授权 storage 目录下的托管 PDF 用于去重。启用后同步当前和新增论文原件、文件名、指纹、题录和所选分类。本机写入由 Zotero 接管，网页模式将文件发送到 Zotero 授权的存储服务。已启用的 Obsidian 同步也可能导出新增论文的题录。应用使用系统加密存储保存持续授权密钥，目录授权、文献关联、冲突比对所需题录和中断步骤保留在本机 connections 目录中。关闭同步删除应用留存的密钥，保留去重和移除记录。
- 添加单篇题录需另行确认。所选接口会收到查重所需的标题和标识，创建「文档」时写入题名、作者、集合标识、含 PDF 指纹的标签和 PaperViz 回链。不会传送 PDF、笔记或对话。Zotero 自身可按同步设置上传更改。取消或断开不会删除已写入的内容。详见[连接说明](docs/connect/README.zh-CN.md#连接文献集合)。

### 导入、导出和反馈

「设置 → 帮助与反馈」只在本机保存 JSON，包含版本、平台、经初步遮挡的描述和可选截图。文字可能仍有遗漏，图片不会自动打码。分享前请自行检查。

## English

Reading, search, OCR and notes run locally by default. The offline dictionary and OCR models ship with the app. PaperViz includes no analytics, advertising or automatic feedback upload. Operating system settings control crash diagnostics.

### Library, backup and removal

- The default app profile is `~/Library/Application Support/PaperViz` on macOS or `%APPDATA%\PaperViz` on Windows. **Settings → General → Show files** opens the active library. Its default location is `Library/` in the app profile. After a move, `location.json` records the new path. The old folder remains.
- Within the library, `originals/` contains SHA-256 named PDF copies. The `library.sqlite` database and its WAL can contain metadata, reading positions, page text and coordinates, annotations, translations, chats, images, notes, revisions and lookup history. Settings, queries, selections, nearby text and bookmarks can also contain sensitive material.
- V0.0 has four reading tools. Replacing the app leaves the library in place. Copies can contain records from development builds even when the current interface does not display them. Check the contents before sharing a backup or handing over a device.
- PaperViz does not separately encrypt the library, JSON backups or separate library copies. Protect your OS account and consider disk encryption. Use **Settings → General → Back up** and choose a private location outside the library. Backups include Trash and pending drafts. They exclude connection settings, secrets and the external tools’ shared selection. The paper, a note quoting that selection or a lookup can still contain the same text. Avoid copying an individual database file while the app is running. The hidden staging folder `.pv-copy-…` under the chosen destination also holds private data. A power loss may leave a partial copy there. Do not use it as a finished backup.
- After a failed library write, a recovery copy of a note or chat can remain in the app profile’s browser storage. It is scoped to the library path, paper and record and may include images and unsent text. If local storage also fails, the temporary copy exists only in memory. Save a separate copy, review or retry before quitting or switching libraries. These recovery copies are excluded from JSON backups and separate library copies.
- **Pick up where you left off** shows the last paper’s title and page on your desk. Keep this in mind when sharing your screen. Opening **Recap** reads recent chats and notes for that paper, including the last selected cross-paper note if it is still linked. Previews use titles and sent questions. Draft text stays in the conversation. A page-scoped draft records its starting page.
- Uninstalling leaves data in place. Back up and quit before reviewing current and previous libraries, the app profile and exported files for removal. Preserve external originals, vaults and other tools’ data. Permanent deletion of a library copy cannot securely erase database remnants or other backups.

### What a model receives

- Detection looks for executable files. Sign-in, usage queries and model discovery can contact a service without sending paper content. With **API key**, **Find models** can send your key to the address you enter even before saving. Check the [URL and protocol](docs/connect/README.md#local-and-api-connections) first. Local model requests carry no API key. Third-party clients manage their own sign-in.
- Chat and translation defaults, chat shortcuts, tool permissions and vault paths in the app profile’s `connections/` folder persist across library changes. Saved API keys use Electron safeStorage encryption. Chat and translation on one connection share its URL, protocol and key. Re-enter the key after changing the URL or protocol. Saving a replacement connection or key stops pending requests on the old connection. Choose a model again in earlier chats.
- **Ask AI** sends the question, selected scope and relevant conversation. **Full text** uses the indexed text of each page. Figure questions may include the displayed image, full page or crop with available captions and related excerpts. Switching provider, model or connection separates subsequent context. Changing only the reasoning setting retains context. The library stores conversations and per-chat model selections locally without connection credentials.
- Full and paragraph translations send source blocks and glossary entries to the translation provider. Once you choose **Translate all**, Codex waits for indexing to finish. With other providers the first batch from the current page can be sent while the remaining pages are still being indexed. A paper translation may send several batches at once and continue while you read another paper or return to the desk. Pausing or cancelling cannot recall material already received. Automatic selection lookup in **Words** runs locally. Explicit model requests and optional fallback for manual misses send the query and up to 480 nearby characters to the translation provider. OS settings govern system dictionary behavior. Clearing unsaved lookups leaves bookmarks and exported Markdown intact.
- Choose trusted clients and configurations. A local process can forward requests to a remote model, keep records or perform previously authorized operations. Charges may apply. Disconnecting a service stops its PaperViz connection. Manage the provider account, service history and outside copies separately.

### CLI and MCP permissions

Local tools start disabled. When enabled, the bridge listens only on `127.0.0.1` with a new port and session secret on each start. Programs able to read `connections/session.json` share the same access. External clients may forward or retain what they receive.

Choose **Tool access** in **Settings → CLI · MCP**. New installations default to **Only shared passage**. Tools can read the selected passage and that paper’s metadata, verify quotes within it, open its page and propose drafts for that paper. Clearing the passage stops those operations. **Library metadata** also allows library-wide metadata search, quote checks on any indexed page, navigation and draft proposals even without a shared passage. Previously enabled v1 tools retain this wider access on upgrade.

**The app profile remembers tool settings. Each launch starts without a shared passage.** PaperViz holds one passage in memory. A selection staged while tools are off becomes readable if you enable tools before quitting. Only the selected text is shared by default. You can preview and authorize nearby text separately, up to 150 UTF-16 code units on each side. Replacing or clearing the passage, trashing its paper, disconnecting or quitting ends that grant. Opening an older library clears its previously saved selection.

**Disconnect** also closes the bridge. Revoking access leaves pending drafts, notes and external copies intact. Linked drafts retain a page, offsets and checksums in backups so PaperViz can recheck the quotation against the restored source. [Before switching libraries](docs/GUIDE.md#switch-libraries-safely), disconnect to prevent wider access from carrying over to the next library.

### Obsidian and Zotero

Initial detection checks installation paths, the presence of a Zotero profile registry and registered Obsidian vault paths. The connection step checks local folders and starter filenames and queries the local Zotero API for personal collections. Detection grants no write access. Confirming automatic setup authorizes the checked actions. If both are selected, the notes folder can be ready before Zotero grants access.

Choosing a folder alone leaves sync off. **Preview sync scope** and **Preview library** generate local previews without reading destination notes. With sync enabled, current and future notes (including archived notes), annotations, images, bibliographic details and topics are grouped by paper under `PaperViz/` in the chosen folder. Automatic setup also writes last pages, available Zotero links and templates. It includes papers without annotations except an untouched guide. Existing sync permissions retain their earlier scope. Chat and lookup histories are excluded. Passages and answers you keep in notes and translations you highlight may be exported with those notes or annotations. Check sharing and cloud sync settings for the destination.

The app profile’s `connections/reading-notes.sqlite` records paths and sync state. Before replacing a file, PaperViz keeps up to three distinct prior copies per library, vault and paper, including the personal section. These copies have no separate encryption and sit outside the library JSON backup. Disconnecting or switching folders leaves exported files and local records in place. Back up the complete vault separately. Return links can include quoted text. Review links, images and notes before sharing.

Zotero searches use read-only local requests. Confirm the PDF before importing a copy. Other local programs may access Zotero while local communication is enabled. The app profile remembers the collection and available account and server IDs. Library backups can include linked item, collection and paper IDs.

- Compatible Zotero 10+ clients can prompt for local collection creation. Versions 7–9 have read-only local access. If you choose a web write, PaperViz sends a personal read/write key to `api.zotero.org` to verify the same account, list collections and create one if needed. One-time actions do not retain Zotero keys. Revoke web keys in Zotero.
- Two-way sync requires separate approval. Preview checks personal library metadata and stored PDFs under the selected storage directory. Sync copies existing and future originals, filenames, fingerprints, citations and selected folder names. Local writes go through Zotero. Web mode sends files to Zotero’s authorized storage service. Active Obsidian sync may also export new citations. The app encrypts ongoing credentials using system storage. Directory grants, paper mappings, comparison metadata and unfinished steps stay in the local connections folder. Stopping sync removes the app’s key and keeps duplicate and removal records.
- Adding a citation requires separate confirmation. The selected API receives title and identifier queries to check for duplicates. A new Document contains the title, author, collection ID, a tag with the PDF fingerprint and a PaperViz link. No PDF, notes or chats are sent. Zotero’s own sync may upload changes. Cancelling or disconnecting leaves committed writes intact. See [Connect tools](docs/connect/README.md#connect-a-collection).

### Imports, exports and feedback

**Settings → Help & feedback** saves a local JSON file with the version, platform, partially redacted description and optional screenshot. Automated redaction can miss details and does not mask images. Inspect the file before sharing.
