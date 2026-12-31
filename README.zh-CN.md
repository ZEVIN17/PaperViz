<p align="center">
  <a href="README.md">English</a> · <strong>简体中文</strong>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="media/press/brand-dark.png">
    <img alt="PaperViz" width="260" src="media/press/brand.png">
  </picture>
</p>

<p align="center">
  <strong>一款轻松上手、精美好用的开源论文阅读器。</strong><br>
  把 PDF 拖到书桌上就能读，无需注册，也不用装插件。
</p>

<p align="center">
  <a href="https://zevin17.github.io/PaperViz/"><picture>
    <source media="(prefers-color-scheme: dark)" srcset="media/press/brand-site-zh-CN-dark.png">
    <img alt="前往 PaperViz 官网看演示、下载安装包" width="234" src="media/press/brand-site-zh-CN.png">
  </picture></a><br>
  <a href="https://github.com/ZEVIN17/PaperViz/releases/download/v0.0.0/PaperViz-V0.0-mac-arm64.dmg">Mac（Apple 芯片）</a> · <a href="https://github.com/ZEVIN17/PaperViz/releases/download/v0.0.0/PaperViz-V0.0-win-x64.exe">Windows x64</a> · <a href="docs/GUIDE.zh-CN.md">指南</a>
</p>

<p align="center">
  <a href="https://zevin17.github.io/PaperViz/"><img width="720" src="media/press/PaperViz-Hero-16x9-zh-CN.webp" alt="前往 PaperViz 官网。左侧是 BERT 第 3 页的图 1，右侧便笺里保留着原图、题注和页码。"></a>
</p>

## 左边读原文，右边随手查、随手记

第一次打开 PaperViz，可以直接选 **跳过设置**。手边没有 PDF？翻开[内置指南](sample/PaperViz-Guide-zh.pdf)，就能试试划词、标注和写便笺。

柔和的纸色衬着原文，常用工具收在右侧。拖动分栏线，给图表或笔记多留一点空间。想专心读原文，再点一下当前工具就能收起侧栏。

### 双语透镜 · 离线查词，双语对读

选中一个英文单词，点 **翻译** 就能查本机词典。接入翻译服务后，可以先试译一段，再[对照阅读整篇论文](docs/TRANSLATION.zh-CN.md)。等待译文时照常读原文，完成后还能导出双语 PDF。

### 灵感便笺 · 把想法写在引文下面

选中一句话，点 **引用**，原句和页码就进了便笺。读到另一篇论文时，也能把相关段落放进同一份便笺。点各自的页码，就能回到对应的原文。

### 论文视界 · 看图表，不用来回翻页

选中正文里的「Table 5」，点 **在视界中查看**。原表、题注和相关段落在右侧展开，左边还停在刚才读的那一行。

表中可选的数字还能直接比较。在 BERT 的表 5 里，点 **核算**，选中 MNLI-m 一列的 84.4 和 83.9，就能看到两者相差 **0.5 个百分点**。引用到便笺后，原表、算式和页码都在一起。

<picture>
  <source media="(max-width: 680px)" srcset="media/press/readme-zh-evidence-small.webp">
  <img src="media/press/readme-zh-evidence.webp" alt="BERT 表 5 与便笺的两处特写。核对同一列的 84.4 和 83.9，便笺把差值 0.5 和自己的问题记在一起，点 p. 8 能回看原表。">
</picture>

### 研读助手 · 带着原文和图表提问

“去掉下一句预测后，为什么 QNLI 的分数降得更多？”

选中相关段落就能提问。模型支持图片时，还可以框出表格里的几行。发送前先核对材料，收到回答后点引用的页码回看原文，确认后再点 **采纳到便笺**。

[用 BERT 的图 1 和表 5 试一遍](docs/BERT.md#中文)

## 回到书桌，继续阅读

书桌上可以按课题整理论文。点 **继续阅读** 里的标题，回到上次读的位置。打开 **研究回顾**，能找回最近的便笺和对话，连昨天写到一半的问题也留在原来的对话里。

<picture>
  <source media="(max-width: 680px)" srcset="media/press/readme-zh-desk-small.webp">
  <img src="media/press/readme-zh-desk.webp" alt="书桌上的继续阅读停在 BERT 第 8 页，旁边是研究回顾入口。">
</picture>

只记得自己写过的一句话？在书桌搜索框输入几个字，点 **查找便笺**。想比较几篇论文的说法，按 **⌘K**（Windows 用 **Ctrl+K**）跨篇搜索原文，把选中的段落存为对读便笺。

## 继续用你熟悉的工具

- **Zotero**　从已有集合中[导入 PDF 副本](docs/connect/README.zh-CN.md#从-zotero-带入附件)。新建集合和添加题录需要分别授权。
- **Obsidian**　单条便笺可导出为 Markdown 或 PDF。也可以先预览，再授权[自动同步到 Obsidian](docs/connect/README.zh-CN.md#把便笺送到-obsidian)。自动同步覆盖整个书库，包括归档便笺。
- **Codex 和 Claude Code**　连接已有客户端，或接入本地模型、兼容 API。翻译和问答可以[分别选择服务](docs/connect/README.zh-CN.md#选择服务)。

## 安装与数据

[PaperViz V0.0](https://github.com/ZEVIN17/PaperViz/releases/tag/v0.0.0) 支持搭载 Apple 芯片的 Mac 和 Windows x64。在 Mac 上打开 DMG，把 PaperViz 拖到「应用程序」。在 Windows 上运行 EXE，按提示安装。Mac 版使用临时签名，未经 Apple 公证。Windows 版未签名。遇到系统拦截，请保留安全设置。

- **留在本机。** 书库保存 PDF 副本、阅读位置、标注和便笺。断网也能全文检索、查词、识别扫描页。书库和备份没有单独加密，升级前请先[备份书库](docs/MIGRATION.md)。
- **全文翻译和 AI 问答需要接入服务。** 即使客户端在本机运行，也可能把原文、图片和问题发给远程服务并产生费用。[查看各项功能会发送什么](PRIVACY.md#中文)。

## 开源与反馈

[从源码构建](docs/DEVELOPMENT.md) · [贡献指南](CONTRIBUTING.md) · [反馈问题](https://github.com/ZEVIN17/PaperViz/issues) · [报告安全问题](SECURITY.md) · [版本记录](CHANGELOG.md)

代码采用 [Apache-2.0](LICENSE)，[离线词典](docs/LEXICON.md)采用 CC BY-SA 4.0，原创练习论文采用 [CC0](https://creativecommons.org/publicdomain/zero/1.0/)。图中的论文摘录、裁切及标注取自 [Devlin 等人的 BERT 论文](https://aclanthology.org/N19-1423/)（© 2019 ACL，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）。[组件与字体许可](THIRD_PARTY.md)。
