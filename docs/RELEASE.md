# PaperViz V1.0 发布与公告 · Releases and notices

[升级与恢复 / Upgrade](MIGRATION.md) · [官网检查 / Website](site/README.md) · [隐私 / Privacy](../PRIVACY.md)

## 发布 V1.0

1. 从当前稳定版出发，审查候选分支到 `main` 的差异。保留历史标签、Release 与旧安装包。对外版本用 **V1.0**，标签用 `v1.0`。npm 与 Electron 的三段版本由 `package.json` 提供。用 `npm version 1.0.0 --no-git-tag-version` 处理尚未更新的源码。已是目标版本时跳过。
2. Node.js 24+ 下运行 `npm ci`、`npm run guide`、`npm run build`、`npm run e2e`。检查两个语言的内置指南，核对许可及隐私说明。不要把测试库、密钥或本地路径放进 Git。
3. 在 Apple Silicon 运行 `npm run pack:mac`，Windows x64 运行 `npm run pack:win`。构建脚本会从版本生成文件名并禁止自动发布。两台机器都要使用同一提交和指南。运行下方安装验收与[官网检查](site/README.md)，把当前安装版的截图和回执一起更新，再跑 `npm run verify`。
4. 在受保护环境手动运行 **Desktop verification**，完成 Mac 签名、公证和 Windows Authenticode 检查。手动工作流从固定历史版本中提取程序，核对哈希后测试升级。Windows 另测安装、卸载、重装及原生 CMD 启动。保留 CI 结果。交叉构建、协议回放、临时签名均不足以替代这些检查。
5. 在新建的测试库中用真正的 Zotero、Obsidian、两种 DSH 入口和官方 agy 确认可用性。先测拒绝、断开与重新授权。仅凭授权账号和额度测试一次问答、翻译、图片、取消及超时。桌面包未附 agy 时，检查下载确认、取消、摘要不符和 Google 登录。DSH NEXT 另测带空格的应用名和打包在 app.asar 中的 CLI。不要读账号文件或调用桌面私有服务。
6. 经审查合入 `main`，用最终提交复核。将两份最终安装包放到 `release/`，运行 `npm run release:sums`、`npm run site -- --strict`、`node tests/site/review.cjs --strict`。签名改变文件后必须重验并重新计算摘要。
7. 经维护者明确批准，创建 `v1.0` 草稿，上传 DMG、EXE 和 `SHA256SUMS.txt`。复核两端下载内容、签名、摘要、下载说明及升级指引，再发布正式 Release。等公开下载验证成功，再运行 `npm run site:public`。构建会检查 GitHub 最新正式 Release、两个资源的文件名、地址与 SHA-256。失败时保留原站。检查双语站点后，另行批准部署 `public/` 到 Pages。
8. 上线后验证匿名下载与 `catalog.json`。需要回退时暂停推广，恢复上一份已核验的官网和下载目标。保留历史制品。公告撤回按下方流程增加修订号，不能回退修订号。书库按[独立恢复](MIGRATION.md)处理。

### 通过助手安装

发布前核对标签中的 [INSTALL.md](../INSTALL.md)、[安装技能](../integrations/paperviz-install/SKILL.md) 和两份脚本。使用两端本机的空白账号，依次测试首次运行、重复运行、保留旧授权、外置盘离线及系统拦截。应用入口为 `--setup-defaults`，脚本追加随机标识并核对本次回执。退出码 2 表示书库初始化或校验失败，3 表示已有实例。首次回执只确认安装和书库。用已登录的测试账号，将 `PV_APP` 指向安装版可执行文件，运行 `node tests/setup-installed.cjs --codex`，核对首次两项为空、连接后问答和翻译均就绪且重启可保留。该选项通过真实 Codex 客户端读取模型列表，不发起推理。另测未登录、仅安装和只补一项，确保助手按实际结果回复。官网只在具备两份安装包时提供复制入口。线上构建另核对正式版和 `SHA256SUMS.txt` 的摘要。

[组件清单](../desktop/connect/companion.cjs) 固定腾讯 CodeBuddy 的版本、官方地址、归档和文件树摘要。升级时从 npm 版本记录核对腾讯 tarball 的 integrity。用模块的 `tree` 计算解包目录摘要。先在空账号实测协议、拒绝工具、登录失败与取消，再用专用授权测试问答和翻译。不得随安装包分发第三方组件。

Before publishing, verify the tagged installer scripts and skill on both platforms. Run `node tests/setup-installed.cjs` against the installed build. Use isolated libraries and authorized test accounts. Check system blocks, receipt identity, model sign-in and cancellation. Require matching release hashes for both installers and the checksum file.

### 本机安装验收

在独立临时目录安装。仅在 macOS 举例，目标目录需为空。升级测试的旧版可分别通过 `PV_PREVIOUS_05` 和 `PV_PREVIOUS_06` 指向已核验的程序，工具始终创建一套新配置。

```sh
bash scripts/install-test.sh release/PaperViz-V1.0-mac-arm64.dmg tmp/native
export PV_APP="$PWD/tmp/native/PaperViz.app/Contents/MacOS/PaperViz"
node tests/setup-installed.cjs
node tests/connect/providers-ui.cjs
node tests/reader.cjs
node tests/inbox-ui.cjs
node tests/inbox-startup.cjs
node tests/guide-roundtrip.cjs
node tests/upgrade-installed.cjs
node tests/connect/editing-focus.cjs --installed
node tests/control-motion.cjs --new
```

另用临时配置运行本机 Zotero 测试和已核验的 DSH NEXT、Google 安装包测试。Zotero 测试使用空文库、临时授权和随机端口。桌面模型测试仅握手，Google 组件的下载响应来自本地归档。Windows 软件仍需在 Windows 上运行。

    node tests/connect/zotero-sync-live.cjs
    PV_DSH_NEXT="$PWD/tmp/DSH NEXT.app" PV_AGY_TAR="$PWD/tmp/cli_mac_arm64.tar.gz" node tests/connect/desktop-sources-live.cjs

官网实拍由 `node tests/site/capture.cjs` 生成。使用脚本中列出的公开论文及摘要，按标识将 PDF 放入 `tmp/site-v1/`。复查 `tmp/site-v1/screens/` 后将 16 张图和 `capture.json` 一并复制到 `evidence/vzero/showcase/`。不得手改回执。可用 `PV_7Z` 指向 7-Zip，再运行 `node scripts/windows-inspect.cjs` 静态核对 Windows 制品。

## 每版导读和更新提示

**标题点明变化，正文告诉读者去哪里、做什么。** 用界面上的原词，像给同事指路一样自然。省去技术细节和开发背景，少用感叹号。中英文分别写，对照实际操作核对含义。

| 场景 | 写法 | 示例 |
| --- | --- | --- |
| 新版本提醒 | 说清新增能力和入口 | 新增消息中心，点击书桌信封查看。 |
| 升级后的导读 | 邀请读者试一个具体操作 | 在设置中连接常用模型。 |
| 新功能公告 | 标题写功能，正文给出入口 | 打开设置中的「模型服务」，一键连接 Google Antigravity。 |
| 使用技巧 | 写一步操作和结果 | 点击便笺中的页码，即可返回论文对应位置。 |
| 本机事项 | 标题写状态，正文给出下一步 | 请打开 Zotero，继续同步文献。 |

**只计正文。** 每条中文正文最多 50 个字符，英文最多 220 个字符。标题和按钮不计入。提醒和导读各写 1 至 3 点，分别合计。公告和技巧通常一句话就够了。

在 [版本文案](../desktop/whats-new.cjs) 中按 package.json 的版本新增一组，保留旧条目。每组分两段，分别填写 `zh` 和 `en`，两种语言的要点一一对应。

- `update` 在发布校验通过后写入公开目录。旧版用户看到「PaperViz V1.0 已发布」，可以查看更新或稍后提醒。
- `intro` 随应用安装。读者看到「欢迎使用 PaperViz V1.0」，可以打开用户指南。

首次进入书桌的欢迎信独立展示，不占用版本导读。公告、技巧与新版本仅在下次启动时自动展示一次。更正文案沿用原 ID，已删除或已提示的通知不会再次弹出。新消息使用新 ID。

标题中的版本号由程序填写。[本机事项](../desktop/inbox-copy.cjs) 仅由本机状态触发。只有已授权且暂停的本机 Zotero 连接可直接恢复。云端同步、离线和冲突都引导读者查看设置。公告不能触发同步。

Google 组件跟随客户端维护。更新时对照 [ACP Registry](https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json) 核实 Google 下载源和两个平台的 SHA-256。单独核对 Mac 解包尺寸、文件名与二进制摘要，在 desktop/connect/google-runtime.cjs 更新固定值。用空配置验证取消、校验失败和握手。不能从公告分发程序或指令。

## 单独发布公告

从[三条功能公告和两条技巧](../site/news.example.json)选取需要的示例，改好文案、有效期和版本范围后放入 [site/news.json](../site/news.json)。第一条预览命令可离线查看五类文案，无需发布。

```sh
npm run news:preview -- site/news.example.json 2027-01-10T12:00:00Z
npm run news:check
npm run news:preview
npm run news:stage
git diff -- site/news.json public/catalog.json
```

- 标题单独限制为 80 个字符。正文采用上面的长度规则。只写纯文本，不放链接、HTML、脚本或安装命令。
- 使用唯一小写 `id`，例如 `note-page`。小改保留原 ID，需要重新提醒时换 ID。每次修改或撤回都递增 `revision`。一次最多 24 条。
- `kind` 取 `tip` 或 `announcement`。动作仅限 `none`、`guide`、`help`、`connections`。时间用 UTC 秒，含 `from` 不含 `until`。可选 `min`、`max` 为包含边界的三段机器版本。
- `news:stage` 只在本地替换目录的消息字段。核对版本、下载 URL、哈希均未变。经批准合入 `main` 并单独部署目录文件，无需重发应用。若站点还在上一个版本，不要用候选站覆盖。
- 撤回时删掉该条并提高修订号。下一次成功检查后消失。离线缓存最多七天。应用不会上报已读、设备信息或本机待办。

## Release checklist

Review the candidate against `main`. Keep previous tags and releases. V1.0 uses tag `v1.0` and full internal SemVer. Build the guides and app from the same checkout. Run the local tests above and `npm run verify`. Capture fresh screenshots from an installed app and preserve their receipt. Use the protected manual **Desktop verification** workflow for signed native macOS arm64 and Windows x64 builds, historical profile tests and Windows reinstall checks. Verify actual external tools and providers in disposable accounts with permission.

Run `npm run release:sums` on final signed files. Verify the local site and both downloads. Obtain approval before publishing a draft as stable. Once the release and download checks pass, run `npm run site:public` and the [website checks](site/README.md). Deploy only after separate approval. For rollback, restore verified download targets and use an independent library copy.

## Release highlights

Add the exact package version in [desktop/whats-new.cjs](../desktop/whats-new.cjs). Keep previous entries. Use `update` to introduce new features in the verified release catalog. Use `intro` to suggest a first step in the installed app. Write one to three bullets for each, naming the feature and its location. Use familiar control names and a friendly, direct tone. Write each language naturally and check that the steps match.

The first welcome letter is separate. A public message opens the Inbox once on the next launch. Keep the original ID for corrections so deleted messages stay hidden.

Each body has a limit of 50 Chinese or 220 English characters across its bullets. Titles and buttons are counted separately. The example preview above shows both messages, feature news, tips and a local task. Only a paused local Zotero connection with prior permission offers **Resume sync**. Notices cannot trigger sync.

## Notices without a desktop release

Edit [site/news.json](../site/news.json) using the [feature and tip examples](../site/news.example.json). Give each language a short title (up to 80 characters) and a one-sentence body within the limits above. Choose at most one built-in action. Keep a stable ID for edits. Increment the revision for every change, including removal. Times are UTC with an exclusive end. Version bounds are inclusive. Use the commands above to validate, preview and prepare the local catalog. Confirm download URLs, version and hashes stayed unchanged. After approval, merge and deploy only the catalog. A successful check removes withdrawn entries. Offline content expires after seven days.
