# PaperViz

**随手一记，自带出处。**

PaperViz 是一款本地优先的中英文 PDF 阅读器。把一句原文或一张图放进便笺，点页码就能回到出处。断网也能查词、搜索全文、识别扫描页和做标注。

[English](README.md) · [官网](https://zevin17.github.io/PaperViz/) · [@ZEVIN17](https://github.com/ZEVIN17) · [下载 V0.0](https://github.com/ZEVIN17/PaperViz/releases/tag/v0.0.0) · [使用手册](docs/GUIDE.zh-CN.md) · [隐私](PRIVACY.md)

**[macOS · Apple Silicon ↓ DMG](https://github.com/ZEVIN17/PaperViz/releases/download/v0.0.0/PaperViz-V0.0-mac-arm64.dmg)　 ·　 [Windows · x64 ↓ EXE](https://github.com/ZEVIN17/PaperViz/releases/download/v0.0.0/PaperViz-V0.0-win-x64.exe)**

![BERT 第 3 页的图 1。右侧便笺保留了图、题注和页码](evidence/vzero/showcase/zh-note.png)

## 读 BERT，先问一句

去掉「下一句预测」，SQuAD 的 F1 就会下降 10.7 分吗？

1. 打开 [BERT 第 3 页](https://aclanthology.org/N19-1423.pdf#page=3)，把图 1 引用到便笺。预训练有两个任务，试着记下你认为更重要的那个。
2. 翻到[第 8 页表 5](https://aclanthology.org/N19-1423.pdf#page=8)。第一行是 88.5，第三行是 77.8。读完表注，你会看到第三行还把双向阅读改成了从左到右。
3. 对照前两行。只去掉下一句预测，分数从 88.5 降到 87.9，相差 **0.6 分**。再看同一张表，为什么 QNLI 的差距更大？

截图中的论文选段和标注取自 [Devlin 等人的 BERT 论文](https://aclanthology.org/N19-1423/)（NAACL 2019，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）。可自行下载原文，拖入 PaperViz 试读。

## 四个工具，就在原文旁边

把鼠标停在右侧图标上，或用 Tab 聚焦，查看名称与快捷键。Mac 用 ⌘，Windows 用 Ctrl。

| 快捷键 | 你可以做什么 |
| --- | --- |
| ⌘1　[双语透镜](docs/TRANSLATION.zh-CN.md) | 划选单词查本机词典。需要全文翻译时，左边保留原文，右边显示进度和译文。切换论文，翻译继续。 |
| ⌘2　[灵感便笺](docs/GUIDE.zh-CN.md) | 连同页码引用选段和图表，写下自己的解释。可以找回历史修订，也能导出 Markdown 或 PDF。 |
| ⌘3　[研读助手](docs/connect/README.zh-CN.md) | 围绕选段、当前页或整篇提问。回看回答引用的位置，继续之前的会话。 |
| ⌘4　[论文视界](docs/GUIDE.zh-CN.md) | 找到图表，把题注和正文中讨论它的段落放在一起看。需要时框选局部。 |

![在表 5 中点选 84.4 和 83.9，核对 MNLI-m 的准确率差值](evidence/vzero/showcase/zh-vision.png)

## 下一次打开，接着读

即使把窗口收至最窄，也能并排看清两个课题夹。左右翻页时，**继续阅读** 和 **研究回顾** 固定在这一行的右侧。点前者回到上次读到的位置，点后者找回这篇论文的便笺和会话。

![课题夹独立滚动，最近阅读的论文和研究回顾留在右侧](evidence/vzero/showcase/zh-desk.png)

## 安装 PaperViz

首次打开可以跳过连接设置。拖入一篇 PDF，就能开始阅读、查词和记笔记。

- **Mac**　打开 DMG，把 PaperViz 拖入「应用程序」。当前版本使用本机临时签名，未经 Apple 公证。
- **Windows**　运行 EXE，按提示选择安装位置。当前版本未签名。

如果系统无法确认来源，请保留安全设置。升级前请先[备份书库](docs/MIGRATION.md)。[中文手册 PDF](sample/PaperViz-Guide-zh.pdf) · [从源码运行](docs/DEVELOPMENT.md#zh)

## 哪些资料会离开电脑？

- 本机保存 PDF 副本、阅读位置、索引、标注和便笺。选词自动查询只查本机词典。
- 全文翻译和 AI 问答需要配置服务，两者可以选不同模型。远程服务会收到对应的原文、问题和选定材料，可能计费。引用前请回原页核对。
- 首次设置可以跳过。确认后可将笔记同步到 Obsidian，或连接 Zotero 整理题录。新建集合和添加题录分别授权。具体范围见[连接指南](docs/connect/README.zh-CN.md)和[隐私说明](PRIVACY.md)。

## 参与开发

使用 Node.js 24 或更新版本和 npm。运行 `npm ci`，按[工程指南](docs/DEVELOPMENT.md)设置独立的 `PV_HOME`，再运行 `npm start`。使用 `npm test` 检查核心功能。

[贡献指南](CONTRIBUTING.md) · [版本记录](CHANGELOG.md) · [站点构建](docs/site/README.md) · [报告安全问题](SECURITY.md)

代码采用 [Apache-2.0](LICENSE)。[词典数据](docs/LEXICON.md)按 CC BY-SA 4.0 分发，原创练习论文采用 [CC0](https://creativecommons.org/publicdomain/zero/1.0/)。另见[组件和字体许可](THIRD_PARTY.md)。
