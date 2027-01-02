# 隐私与数据位置 · Privacy & storage

[中文](#中文) · [English](#english)

## 中文

PaperViz 默认在本机阅读、检索、识别文字和整理笔记。离线词典与 OCR 模型随安装包提供。应用没有内置遥测、广告或自动反馈上传。操作系统的崩溃诊断取决于系统设置。

### 消息与联网

V1.0 启动后自动检查[公开目录](https://zevin17.github.io/PaperViz/catalog.json)，通常每天一次，也可手动检查。这是默认唯一的外网请求。GitHub Pages 可见 IP 等常规请求信息。请求不带账号、设备标识、应用版本、论文或本机待办。已读、已提示、删除、忽略、稍后提醒和缓存保存在本机 `inbox.json`，缓存超过七天停止展示。点击版本、历史更新或欢迎信中的 Star 按钮，才打开对应 GitHub 页面。不会替您点 Star 或运行安装包。

连接外部工具、问答和翻译需用户操作或已有授权。本机 Zotero 与本地模型可使用回环接口。网页传输需主动触发。Zotero 自身的云同步、外部模型程序和系统剪贴板由相应软件和系统管理。

### 书库、备份和卸载

- 默认应用目录为 macOS 的 `~/Library/Application Support/PaperViz` 或 Windows 的 `%APPDATA%\PaperViz`。「设置 → 通用 → 打开目录」显示当前书库。默认书库位于应用目录下的 `Library/`。更换位置后，`location.json` 保存书库路径，旧目录保留。
- 书库内的 `originals/` 保存按 SHA-256 命名的 PDF 副本。`library.sqlite` 及其 WAL 文件可包含题录、位置、页面文字与坐标、标注、译文、对话、图像、便笺、修订和词句历史。设置、查询、选区、相邻原文和收藏也可能包含敏感信息。
- 更换程序会保留旧书库。研发版留下的记录即使在当前界面不可见，也可能随书库副本转移。分享或移交设备前请检查备份范围。
- 书库、导出的 JSON 和「大书库备份」生成的文件夹均未另行加密。请保护系统账户，按需启用磁盘加密。通过「设置 → 通用 → 备份书库」生成副本，保存在书库外的私密位置。备份包含回收站及待采纳草稿，排除连接配置、密钥和接口共享选区。论文原文及曾引用该选段的笔记等仍可能含同样的文字。不要在程序运行时单独复制数据库。制作副本时，所选目录下的隐藏临时文件夹 `.pv-copy-…` 也有私密内容。断电可能留下未完成的副本，请勿将其用作正式备份。
- 书库写入失败时，便笺或会话的恢复副本可暂存在应用配置目录的浏览器本地存储中，按书库路径、论文和条目区分，可能包含图片和未发出的文字。若本地存储也不可写，临时内容仅在内存。看到提示后请在退出或换库前另存、核对或重试。这些恢复副本不随 JSON 或独立书库副本转移。
- 书桌主页的「继续阅读」显示最近阅读的论文题名和页码。共享屏幕时请留意这两项信息。「研究回顾」仅在主动打开时读取当前论文的近期会话和便笺，包括仍与该文关联、上次选中的跨篇便笺。预览显示已发问题或标题，草稿正文留在会话中。按页起草的问题会记录起草页。
- 卸载保留数据。清理前先备份并退出，核对现有和旧书库、应用目录及手动导出文件。请勿删除外部原件、笔记库或其他工具的资料。永久删除书库副本不能安全擦除数据库残留或其他备份。

### 通过助手安装

助手从 GitHub 下载正式版与摘要。PaperViz 在本机核验书库与已保存的连接，不读取第三方登录文件，不试用模型，也不开启新同步。助手会收到安装结果、版本、书库是否新建、两项模型与推理档位。回执保存在应用目录的 `default-setup.json`，不含书库路径、正文、密钥或账号。助手自身的服务条款也适用。

官网复制的安装指令允许助手在首次安装时，为问答和翻译连接它已登录的本机客户端。PaperViz 通过客户端查询登录状态和模型列表，可能访问服务商。设置期间不发送论文或试用问题。以后使用问答或翻译时，所选材料会发给该服务，可能计费。只想安装阅读器时，可以让助手跳过模型连接。

### 模型会收到什么

- 连接 WorkBuddy 时，只有确认下载后才访问 `registry.npmjs.org`。组件经校验后保存在应用目录，登录由腾讯 CodeBuddy 完成。OpenCode 使用已安装的命令行。外部程序可能联网、保留会话或产生费用。

- Antigravity 和 DSH 检查本机应用路径及系统登记项，不读取账号凭据。切换来源需重新授权。只有确认下载后才会向 `storage.googleapis.com` 请求 Google 官方组件，校验 SHA-256 后存放在 PaperViz 配置目录。登录由 Google 完成。ACP 会话使用临时目录，拒绝文件、命令和工具请求。服务可能保留会话。手动交接只把问题放到剪贴板。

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

推荐 `storage` 时只检查标准目录和数据库文件是否存在，待确认后才读取附件。连接集合可单独使用，预览和启用分开确认。整库 Markdown 同步含关联论文题名和对读便笺回链。

首次检测检查软件位置、Zotero 配置文件是否存在及 Obsidian 登记的库路径。进入连接步骤时，程序在本机检查目录和起始文件名，经本机接口读取 Zotero 个人集合列表。检测不授予写入权限。设置助手中点「确认连接」会对已勾选的项目执行相应操作。两项都选时，笔记库可能在 Zotero 授权前就已建好。

单独选择目录不会写入笔记。授权后，PaperViz 可在所选目录的 `PaperViz/` 下按论文整理 Markdown，包括题录、课题、阅读页、回链、便笺（含归档）、图片、标注和模板。未批注的指南除外。勾选随论文归档和恢复后，管理段会反映本机的移除和恢复，确认后可将可识别的纯文本修改写回便笺。手写区保留。原授权不自动扩大。会话和查词历史不导出，保存在便笺或标注中的内容可能导出。

自动同步在应用配置目录 `connections/reading-notes.sqlite` 记录文件位置与同步状态。替换文件前，会按书库、目标库和论文保留最近最多三份不同的完整旧稿，包括手写区。这些副本未另行加密，不随书库 JSON 导出。断开或更换目录会保留已写出的文件和本机记录。备份书库时请另存完整笔记库。回链可能包含原文引句，分享前请检查链接、图片和笔记。

Zotero 本机检索只读，确认后导入 PDF 副本。开启本机通信期间其他程序也可能访问 Zotero。集合选择与账户、服务器等可用标识保存在应用配置中。已关联的条目、集合和论文标识可随书库备份转移。

- 支持本机写入的 Zotero 10+ 可按提示授权创建集合。7–9 本机只读。选择网页写入后，程序向 `api.zotero.org` 发送个人文库读写密钥，核验同一账户，查询集合并按需创建。单次操作不保存 Zotero 密钥，网页密钥需在 Zotero 撤销。
- 同步单独授权。预览读取个人文库题录和指定目录的托管 PDF 用于去重。同步包含所选范围的原件副本、文件名、指纹、题录和可选分类。本机由 Zotero 写入，网页模式使用其云存储。持续授权的密钥由系统加密。关联、版本、移除记录和操作进度保存在本机。关闭同步清除本机密钥。已启用的 Obsidian 同步可能整理新增论文。
- 完整管理可联动回收与恢复。共享论文默认仅移出所选集合。勾选便笺与标注后，可将单篇便笺正文、摘录、批注、坐标和回链写入 Zotero，读取相应条目下的笔记和标注以便核对。不共享对话和跨论文便笺。Zotero 开启云同步时可能上传这些内容。
- 添加单篇题录需另行确认。所选接口会收到查重所需的标题和标识，创建「文档」时写入题名、作者、集合标识、含 PDF 指纹的标签和 PaperViz 回链。添加题录本身不发送 PDF、笔记或对话。已开启的同步会按授权继续。Zotero 自身可按同步设置上传更改。取消或断开不会删除已写入的内容。详见[连接说明](docs/connect/README.zh-CN.md#连接文献集合)。

### 导入、导出和反馈

「设置 → 帮助与反馈」只在本机保存 JSON，包含版本、平台、经初步遮挡的描述和可选截图。文字可能仍有遗漏，图片不会自动打码。分享前请自行检查。

## English

Reading, search, OCR and notes run locally by default. The offline dictionary and OCR models ship with the app. PaperViz includes no analytics, advertising or automatic feedback upload. Operating system settings control crash diagnostics.

### Inbox and networking

The only default internet request in V1.0 checks the [public catalog](https://zevin17.github.io/PaperViz/catalog.json) after launch, normally once a day or on request. GitHub Pages can see the IP address and ordinary request headers. PaperViz sends no account, device identifier, app version, library or local issues. Read, shown, deleted, ignored and snoozed message IDs and a seven-day cache stay in `inbox.json`. Release links and the welcome letter’s Star link open GitHub only on request. PaperViz never stars a project or runs an installer for you.

External integrations, questions and translations require user action or prior approval. Local Zotero and local models can use loopback. Web transfers require explicit action. Other software manages its own cloud sync, provider access and system clipboard behavior.

### Library, backup and removal

- The default app profile is `~/Library/Application Support/PaperViz` on macOS or `%APPDATA%\PaperViz` on Windows. **Settings → General → Show files** opens the active library. Its default location is `Library/` in the app profile. After a move, `location.json` records the new path. The old folder remains.
- Within the library, `originals/` contains SHA-256 named PDF copies. The `library.sqlite` database and its WAL can contain metadata, reading positions, page text and coordinates, annotations, translations, chats, images, notes, revisions and lookup history. Settings, queries, selections, nearby text and bookmarks can also contain sensitive material.
- Replacing the app leaves the library in place. Copies can contain records from development builds even when the current interface does not display them. Check the contents before sharing a backup or handing over a device.
- PaperViz does not separately encrypt the library, JSON backups or separate library copies. Protect your OS account and consider disk encryption. Use **Settings → General → Back up** and choose a private location outside the library. Backups include Trash and pending drafts. They exclude connection settings, secrets and the external tools’ shared selection. The paper, a note quoting that selection or a lookup can still contain the same text. Avoid copying an individual database file while the app is running. The hidden staging folder `.pv-copy-…` under the chosen destination also holds private data. A power loss may leave a partial copy there. Do not use it as a finished backup.
- After a failed library write, a recovery copy of a note or chat can remain in the app profile’s browser storage. It is scoped to the library path, paper and record and may include images and unsent text. If local storage also fails, the temporary copy exists only in memory. Save a separate copy, review or retry before quitting or switching libraries. These recovery copies are excluded from JSON backups and separate library copies.
- **Pick up where you left off** shows the last paper’s title and page on your desk. Keep this in mind when sharing your screen. Opening **Recap** reads recent chats and notes for that paper, including the last selected cross-paper note if it is still linked. Previews use titles and sent questions. Draft text stays in the conversation. A page-scoped draft records its starting page.
- Uninstalling leaves data in place. Back up and quit before reviewing current and previous libraries, the app profile and exported files for removal. Preserve external originals, vaults and other tools’ data. Permanent deletion of a library copy cannot securely erase database remnants or other backups.

### Installing through an assistant

Your assistant downloads the stable release and checksums from GitHub. PaperViz checks the library and existing grants locally without reading third-party credentials, using a model or starting sync. The local `default-setup.json` receipt gives your assistant the installation status, version, whether a library was created, and model and reasoning settings. It excludes paths, document content, credentials and account identifiers. Your assistant’s own terms apply.

The prompt copied from the website authorizes the assistant to connect its signed-in local client for chat and translation on first install. PaperViz checks sign-in status and model availability through that client, which may contact the provider. Setup sends no paper or test prompt. Using chat or translation later sends selected material to that service and may incur charges. To install the reader alone, ask the assistant to skip model setup.

### What a model receives

- After you approve a WorkBuddy component download, PaperViz retrieves it from `registry.npmjs.org` and verifies it in the app profile. Tencent CodeBuddy handles sign-in. OpenCode uses the existing CLI. External programs may go online, retain sessions or incur costs.

- Antigravity and DSH discovery checks local installation paths and OS registrations without reading credentials. Switching sources requires new permission. After confirmation only, PaperViz downloads the official Google component from `storage.googleapis.com`, verifies SHA-256 and stores it in its application data directory. Google handles sign-in. ACP sessions use temporary folders and deny file, command and tool requests. Providers may retain sessions. Manual handoff puts only the typed question on the clipboard.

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

Storage suggestions check for the default folder and database file without reading attachments. Connecting, previewing and approving are separate steps. Full Markdown sync includes related paper titles and shared note links.

Initial detection checks installation paths, the presence of a Zotero profile registry and registered Obsidian vault paths. The connection step checks local folders and starter filenames and queries the local Zotero API for personal collections. Detection grants no write access. Choosing Connect authorizes the checked actions. If both are selected, the notes folder can be ready before Zotero grants access.

Choosing a folder alone leaves sync off. With permission, PaperViz organizes references, topics, last pages, links, notes (including archived notes), images, highlights and templates under `PaperViz/`. An untouched guide stays out. Optional archive and restore updates managed blocks in place. Verified plain-text edits can be imported with confirmation. Personal writing and prior permission limits are preserved. Chat and lookup histories are excluded. Content saved in notes or highlights may be exported.

The app profile’s `connections/reading-notes.sqlite` records paths and sync state. Before replacing a file, PaperViz keeps up to three distinct prior copies per library, vault and paper, including the personal section. These copies have no separate encryption and sit outside the library JSON backup. Disconnecting or switching folders leaves exported files and local records in place. Back up the complete vault separately. Return links can include quoted text. Review links, images and notes before sharing.

Zotero searches use read-only local requests. Confirm the PDF before importing a copy. Other local programs may access Zotero while local communication is enabled. The app profile remembers the collection and available account and server IDs. Library backups can include linked item, collection and paper IDs.

- Compatible Zotero 10+ clients can prompt for local collection creation. Versions 7–9 have read-only local access. If you choose a web write, PaperViz sends a personal read/write key to `api.zotero.org` to verify the same account, list collections and create one if needed. One-time actions do not retain Zotero keys. Revoke web keys in Zotero.
- Sync requires separate approval. Preview checks personal library metadata and stored PDFs for duplicates. Sync copies PDFs, filenames, fingerprints, references and optional topics within scope. Local writes use Zotero. Web transfers use its authorized storage. Ongoing keys use system encryption. Mappings, versions, removal records and pending steps stay local. Stopping sync clears the stored key. Active Obsidian sync may organize newly imported papers.
- Full management can sync trash and restore. Shared records normally lose only the selected membership. Optional note and highlight sharing writes single-paper note text, quotes, comments, positions and links to Zotero. It reads related notes and highlights for review. Chats and multi-paper notes stay out. Zotero cloud sync may upload these changes.
- Adding a citation requires separate confirmation. The selected API receives title and identifier queries to check for duplicates. A new Document contains the title, author, collection ID, a tag with the PDF fingerprint and a PaperViz link. Adding a citation alone sends no PDF, notes or chats. Active sync continues within its grant. Zotero’s own sync may upload changes. Cancelling or disconnecting leaves committed writes intact. See [Connect tools](docs/connect/README.md#connect-a-collection).

### Imports, exports and feedback

**Settings → Help & feedback** saves a local JSON file with the version, platform, partially redacted description and optional screenshot. Automated redaction can miss details and does not mask images. Inspect the file before sharing.
