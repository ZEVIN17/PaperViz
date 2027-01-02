# PaperViz · 运行指南 / Setup

[简体中文](#zh) · [English](#en)

<a id="zh"></a>
## 从源码运行

1. 安装 [Node.js](https://nodejs.org/) 24 或更新版本，使用随附的 npm。
2. [下载源码](https://github.com/ZEVIN17/PaperViz/archive/refs/heads/main.zip)并解压，或用 Git 克隆仓库。在包含 `package.json` 的文件夹打开终端。
3. 依次运行以下命令。首次下载依赖和 Electron 需要联网。应用窗口打开后可跳过连接设置，直接拖入 PDF。

```sh
npm ci
npm start
```

使用现有书库前请先[备份](MIGRATION.md)。如果只想试用，在上面的 `npm ci` 之后，用下方命令单独启动一份测试书库。

<a id="en"></a>
## Run from source

1. Install [Node.js](https://nodejs.org/) 24 or later with npm.
2. [Download the source](https://github.com/ZEVIN17/PaperViz/archive/refs/heads/main.zip) and unzip it, or clone the repository. Open a terminal in the folder containing `package.json`.
3. Run the two commands below. The first launch needs an internet connection to fetch dependencies and Electron. Skip optional connections and drop a PDF into the window to begin.

```sh
npm ci
npm start
```

[Back up](MIGRATION.md) any existing library before using it. To try a separate library, run `npm ci` and use one of the launch commands below.

## 独立书库 / Separate library

**macOS**

```sh
PV_HOME="$PWD/tmp/sandbox" npm start
```

**Windows PowerShell**

```powershell
$env:PV_HOME = Join-Path $PWD 'tmp/sandbox'
npm start
```

`PV_HOME` 只改变 PaperViz 的数据目录。外部工具使用各自的账户和设置。下载新版源码前，请将测试书库保存在项目文件夹外。

`PV_HOME` changes the PaperViz data directory. External tools keep their own accounts and settings. Keep a copy of the test library outside the checkout before replacing the project folder.

## 开发与检查 / Development

| 命令 / Command | 用途 / Purpose |
| --- | --- |
| `npm test` | 核心测试 / Run the unit and integration tests |
| `npm run build` | 构建阅读器 / Build the reader |
| `npm run e2e` | 构建后运行桌面测试 / Exercise the built app in a desktop session |
| `npm run pack:mac` | 在 Apple Silicon Mac 构建本地 DMG / Build a local DMG on Apple Silicon |
| `npm run pack:win` | 在 Windows x64 构建本地安装包 / Build a local Windows x64 installer |
| `npm run verify` | 核对版本与公告、跑单测、构建桌面与源码站 / Check versions, news, tests and builds |
| `npm run news:preview` | 双语公告预览 / Preview bilingual notices |
| `npm run release:sums` | 检查两份安装包并生成 SHA-256 / Check both installers and produce hashes |
| `npm run site:public` | 核实公开 Release 后生成官网 / Confirm the public release before rebuilding the site |

[发布、回退与独立公告 / Release and announcements](RELEASE.md)

开发构建仅供本机测试，公开分发前需另行检查签名、平台验证和许可。详见[官网构建](site/README.md)、[连接设置](connect/README.zh-CN.md)与[隐私说明](../PRIVACY.md)。

Local packages are development builds. Review signing, platform checks and licenses before distribution. See the [website guide](site/README.md), [connections](connect/README.md) and [privacy notes](../PRIVACY.md).
