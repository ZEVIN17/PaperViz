# 恢复与旧站迁移 · Restore and web migration

[中文指南](GUIDE.zh-CN.md) · [English guide](GUIDE.md) · [English recovery steps](#recover-a-library) · [旧站格式 / Web format](#paperviz-web1)

## 升级、换机或找回旧笔记

**想找回同一篇论文上周的便笺？** 先在 **灵感便笺 → 导出与历史 → 修订历史** 选时间预览全文。关闭预览不会改动现稿。点 **恢复此版本** 才会换回旧稿，替换前的版本会保留在历史中。如果旧版只在备份中，请用 **恢复为独立书库**。普通导入会跳过已有论文和它的备份笔记，回收站里的论文也算已有。重命名 PDF 无法改变这个结果。

### 从 V0.5 或 V0.6 升级到 V1.0

先按下方步骤备份，退出应用后再替换程序。原有 Zotero 同步不会自动开启完整管理。若要联动回收与恢复，先在设置中暂停并核对两端，清除本机授权，再选择范围并重新预览。已开启的旧版笔记同步保留原范围。想把没有批注的论文和最近阅读页也写入 Markdown，请到 **设置 → Obsidian → 自动建库并同步所有论文** 查看范围并另行确认。重新安装后，核对原目录、Zotero 账户和集合再连接。更新后的入门指南可能另存为新 PDF，旧稿和便笺仍属于原版本。

**升级后**　核对原书库路径、阅读页、标注、译文、便笺、会话和同步状态。V1.0 保留书库身份与 `paperviz://` 回链。失效的服务选择会留空，需要重新选择。不要把暂停误认为断开。

**如果启动失败**　退出应用，保留整个原目录与配置，包括 `library.sqlite`、WAL 和 `originals/`。先重连磁盘并检查空间。缺少数据库时不要创建同名空库。用下方独立恢复流程核对备份。必须回退时，在另一目录使用升级前完整副本和原安装包，避免两版同时写同一书库。

**区分两种目录。** 本机书库含 `library.sqlite` 和 `originals/`。独立 Markdown 库含 `PaperViz/Start.md`，两者可能都叫 `PaperViz Library`。选择不同的存放位置，分别备份。换书库后，确认当前库和笔记目录再重新授权。检查 Zotero 的同步状态，避免重复创建集合。换机和回退请保留完整旧书库，在独立副本上核对。

### 切换前

1. **先处理「未保存」。** 保持窗口打开。点 **未保存 → 导出 JSON**，或从 **设置 → 通用 → 查看并导出 → 导出未保存内容** 保存全部临时内容。这份 `paperviz-unsaved-content/1` 可能含草稿、引文和图片，只供手动找回，无法用书库恢复功能导入。恢复写入后回原论文点 **另存恢复副本**。仅在内存中的修改会在退出或重载时丢失。
2. 在 **设置 → 通用** 点 **打开目录**，记下位置。点 **备份书库**，把 `paperviz/1` JSON 存到书库外的私密位置。文件未加密，含原件、回收站、课题与题录、阅读位置、页面文字与坐标、标注、译文、便笺与修订、会话和已保存的草稿，包括待采纳稿。它排除密钥、连接授权和接口共享选区。原文和引文仍可能含相同文字。
3. 在 **设置 → CLI · MCP** 撤销选区分享，建议再点 **断开**。仅清除选区仍会保留已授予的全库权限。模型连接、工具权限与笔记库位置可随本机应用沿用。Obsidian 笔记库和外部文件需单独备份。
4. 原件较多时，JSON 可能超出内存或长度上限。用 **大书库备份 · 保存独立副本 → 选择存放位置…**，选择书库外的私密目录。PaperViz 根据开始时已保存的记录建立独立书库并逐篇核验原件，期间可继续阅读。等核验篇数和副本路径出现后，将生成的整个 `PaperViz Backup …` 文件夹移到新设备。新写入的内容需另做副本。不要只复制 `library.sqlite`，或让多台设备同时写入同一书库。

### 在「设置 → 通用」选对入口

| 你手里有 | 操作 |
|---|---|
| 旧备份，想单独查看或在新设备恢复 | 展开 **恢复为独立书库 → 选择备份并恢复…**。先选 JSON，再选当前书库外的父目录。程序新建 `PaperViz Restored`，重名时加序号，恢复并重启。原书库保留。 |
| JSON 中的新论文，想加入当前书库 | 点 **恢复或导入旧站 JSON**。桌面备份和下方旧站格式都可用。结束时核对跳过的记录数。 |
| 完整书库目录，想继续阅读或切回原库 | 点 **打开已有书库…**，直接选含 `library.sqlite` 和 `originals/` 的目录。也可用 **切回默认书库** 返回默认位置。启动时找不到上次的书库，可按提示重新指定实际目录。 |
| 想把当前库复制到另一位置 | 点 **选择父目录并重启**。目标为所选目录下的 `PaperViz Library`。若它已有有效书库，应用直接打开它。需要新副本时，请选没有这个子目录的位置。 |

新设备若只有从未打开、未改动的初始指南和课题夹，桌面备份中相同 PDF 的指南可以连同练习笔记一起恢复。已经读过或修改过指南时，建议用独立恢复查看旧练习。

**重启后先核对。** 打开一篇熟悉的论文，从便笺点页码核对引文，查看译文、会话和待采纳稿。确认模型、接口权限和笔记同步位置后再使用。核实内容完整前请保留旧环境和备份。

## Recover a library

**Looking for last week's note on the same PDF?** In **Notes → Export and history → Revisions**, select a timestamp to preview the full text. Closing the preview leaves your draft unchanged. **Restore this version** brings back the older draft and keeps the previous version in Revisions. If the older version exists only in a backup, choose **Restore as separate library**. Ordinary import skips existing PDFs and their backup notes, including papers in Trash. Renaming the PDF leaves its content fingerprint unchanged.

### Upgrade from V0.5 or V0.6 to V1.0

Back up as described below, then quit before replacing the app. Existing Zotero permissions do not enable full management. To sync trash and restore, pause, verify both libraries, clear the local key and preview the new scope. Older note sync permissions keep their previous scope. To include papers without annotations and their last pages, review **Settings → Obsidian → Set up a workspace for every paper** and grant access separately. After reinstalling, verify your previous folder, Zotero account and collection. The revised guide can appear as a new PDF. Earlier practice notes stay with their original edition.

**After upgrading**　Check the original folder, page, highlights, translation, notes, conversations and sync status. Library identity and `paperviz://` links remain stable. Select a new provider for any unassigned service. A paused connection keeps its grant.

**If startup fails**　Quit and keep the full library and profile, including `library.sqlite`, WAL and `originals/`. Reconnect the drive and check free space. Never replace a missing database with a blank one. Restore the backup separately as described below. For rollback use the previous installer with a complete pre-upgrade copy in a different folder. Keep one writer at a time.

**Distinguish the two folders.** A local PDF library contains `library.sqlite` and `originals/`. A separate Markdown vault contains `PaperViz/Start.md`. Both folders can be called `PaperViz Library`. Keep them in different locations and back them up separately. Review both locations before renewing access after a switch. Check Zotero sync before creating a collection again. For moves or rollback, retain the old library and inspect a separate copy.

### Before switching

1. **Handle unsaved changes first.** Keep the window open. Choose **Unsaved → Export JSON** or **Settings → General → Review and export → Export unsaved content** for all temporary copies. This `paperviz-unsaved-content/1` extract may include drafts, quotes and images. It supports manual recovery only. Once writing works again, return to the original paper and choose **Save recovery copy**. Changes held only in memory disappear on quit or reload.
2. In **Settings → General**, choose **Show files** and record the location. Choose **Back up** and save the `paperviz/1` JSON privately outside the library. This unencrypted file includes originals, Trash, collections, metadata, reading positions, page text and geometry, marks, translations, notes and revisions, chats and saved drafts including pending proposals. It excludes secrets, connection grants and the passage shared with external tools. The same words may still appear in papers and quotes.
3. In **Settings → CLI · MCP**, choose **Clear selection**. We also recommend **Disconnect**. Clearing a passage leaves wider grants active. Provider settings, tool permissions and vault paths can carry over on this device. Back up your Obsidian vault and external files separately.
4. Large libraries may exceed memory or JSON size limits. Use **Large libraries · Save a separate copy → Choose a destination…** and select a private folder outside the library. PaperViz copies records saved at the start and verifies each PDF while you read. Wait for the verified count and destination. Move the entire `PaperViz Backup …` folder to your other device. Make a fresh copy for later edits. Avoid copying just `library.sqlite` or writing to a live library from multiple devices.

### Choose a path in Settings → General

| Goal | Steps |
|---|---|
| Inspect an old backup or restore on a new device | Expand **Restore as separate library → Choose backup and restore…**. Select the JSON, then a parent folder outside the current library. PaperViz creates `PaperViz Restored`, adding a number if needed, restores there and restarts. Your original library stays in place. |
| Add new papers from JSON to the current library | Choose **Restore or import web JSON**. This accepts desktop backups and the web format below. Check the skipped count when it finishes. |
| Open a complete folder or return to your original library | Choose **Open existing library…** and select the folder containing `library.sqlite` and `originals/`. Use **Return to default library** for the default location. If the last library is missing on startup, follow the prompt to locate its folder. |
| Copy the current library to a new location | Use **Choose parent folder & restart**. PaperViz targets a child folder called `PaperViz Library`. If a valid library already exists there, it opens that library. To make a new copy, pick a parent without that child folder. |

If the new device contains only the untouched starter folder and its unopened guide, a desktop backup with the same guide PDF can restore the practice notes too. If you have already used the guide, restore separately to inspect the earlier exercise.

**After restarting**, open a familiar paper, follow a quote to its page and check translations, chats and pending drafts. Review provider settings, tool permissions and the notes sync destination before using them. Keep the old installation and backup until you have verified the contents.

## paperviz-web/1

旧站暂未确认统一导出格式。以下格式供转换你有权使用的导出文件。程序读取本地 JSON，不连接旧站。示例为合成内容，使用前替换尖括号中的值。

- `pdf` 填完整原件的 Base64，不能填路径或网址。可选的 `sha256` 为原件的小写十六进制摘要。缺少原件或摘要不符时，补齐或更正后重新导入。`translation` 填完整译本 PDF 的 Base64，无译本时省略该字段。
- 课题有唯一编号和名称。将自定义编辑节点转为 HTML，便笺展示前会清洗。页码从 1 起，矩形的左边距和宽度按页宽折算，上边距和高度按页高折算。
- 同一份导出中多个课题引用同一个新 PDF 时，只入库一册，归入第一条记录的课题。论文信息保留各来源。便笺与会话按来源分组，标注全部保留，译本按内容去重。可在 **双语透镜 → 全文 → 导出旧站译本** 分别保存。

No universal web export has been verified. Convert an export you have permission to use to the format below. PaperViz reads the local JSON without contacting the web service. Replace the placeholders in this synthetic example.

- Supply the complete original PDF as Base64 in `pdf`. Paths and URLs are unsupported. An optional `sha256` must match the original in lowercase hexadecimal. A missing original or mismatched hash prevents import. For `translation`, supply a complete translated PDF as Base64 or omit the field.
- Give each project a unique ID and a name. Convert custom editor nodes to HTML. Notes are sanitized for display. Page numbers start at 1. Divide left and width by page width, top and height by page height.
- If several projects in one export refer to the same new PDF, the first collection gets the paper. Paper details list all sources. Notes and conversations retain source topics, marks accumulate and distinct translated PDFs can be saved via **Translation → Paper → Export legacy translation**.

```json
{
  "format": "paperviz-web/1",
  "projects": [{"id":"c1","name":"Reading","color":"#54727c"}],
  "papers": [{
    "id":"old-1","project_id":"c1","title":"Example","author":"Example author",
    "pdf":"<base64>","sha256":"<64 hex>","translation":"<optional base64>",
    "notes":[{"id":"note-1","title":"Question","content":"<p>Why?</p>"}],
    "highlights":[{"page_number":1,"color":"#ffc634","rects":[{"left":0.1,"top":0.2,"width":0.4,"height":0.03}]}],
    "sessions":[{"id":"a","title":"Check","messages":[{"role":"user","content":"Why?"}]}]
  }]
}
```

完整样例 · Working examples — [存储测试 / Storage](../tests/store.test.cjs) · [跨课题 / Multiple projects](../tests/legacy-groups.test.cjs)

## 旧编号修复 · Legacy record keys

旧版已经导入的编号若含有零字节，SQLite 能区分两个编号，早期客户端读出时却可能截掉后半段。新版本只在检测到异常编号时，在书库内创建并校验一份 `before-key-repair-*.sqlite`。该文件包含完整数据库，包括私人便笺与对话，原件仍在 `originals`。妥善保管，勿公开上传。确认副本落盘后，程序在单个事务里分配新编号，并同步指向该记录的修订、分支、跨篇入口和草稿出处。正文不作字符串替换。副本写入或检查失败会停止升级，原记录继续保留。

The first launch after an upgrade checks for ambiguous IDs. When needed, it verifies a private `before-key-repair-*.sqlite` copy in the library before changing any IDs. It includes private records. PDFs remain in `originals`. An unsuccessful backup aborts the migration. The repair updates typed references together in one transaction and leaves the writing intact.

如需回退，先彻底退出 PaperViz，另存当前**整个**书库目录。在新的空目录中复制 `originals`，将升级前的数据库副本复制并命名为 `library.sqlite`。不要带入新库的 WAL 或 SHM。仅在隔离目录中核对旧内容。旧客户端可能把异常编号指向另一条记录，不应继续编辑这些条目。旧版已经覆盖的正文无法从编号推回。

For rollback, quit PaperViz completely and keep the entire current folder. Copy `originals` to a fresh, separate directory and copy the verified database there as `library.sqlite`. Leave out WAL and SHM files from the newer database. Use the older copy for inspection only. Older readers can misdirect edits on ambiguous IDs. Text overwritten before the upgrade cannot be reconstructed from IDs alone.
