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
  <strong>在原文旁，写下你的想法。</strong><br>
  一款开源的 PDF 论文阅读器。原文和译文并排读，点便笺里的页码就能回到原文。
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

## 打开第一篇论文

第一次打开 PaperViz，点**跳过设置**，把 PDF 拖到书桌上就能读。手边没有论文，可以先读[内置指南](sample/PaperViz-Guide-zh.pdf)里的练习论文。离线阅读、做笔记都不用注册，也不用装插件。

遇到生词，选中后点**翻译**就能查本机词典。接入翻译服务后，在[双语透镜](docs/TRANSLATION.zh-CN.md)里可以先试译一段，也可以对照着读完整篇。

读到有启发的句子，选中后点**引用**，在引文下面写下自己的想法。便笺跟着论文走，不必再给笔记建一套目录。

## 对照图表，核实结论

读到实验结论时，作者又提到了前几页的表格。打开**论文视界**，表格、题注和相关段落就出现在手边。正文还停在刚才那一行。

<picture>
  <source media="(max-width: 680px)" srcset="media/press/readme-zh-evidence-small.webp">
  <img src="media/press/readme-zh-evidence.webp" alt="BERT 表 5 与便笺的两处特写。核对同一列的 84.4 和 83.9，便笺把差值 0.5 和自己的问题记在一起，点 p. 8 能回看原表。">
</picture>

表里的数字能选中时，点**核算**，选两个数看差值。引用结果，便笺里就有了原表、算式和页码。

也可以直接问 Codex。选用支持图片的模型，框出图里想问的部分，看一眼随图附上的原文，再发出问题。**研读助手**会列出回答引用的页码，点开就能回到论文核对。

[用 BERT 的图 1 和表 5 试一遍](docs/BERT.md#中文)

## 再读这篇论文

点书桌上**继续阅读**里的论文标题，回到上次读的那一页。旁边的**研究回顾**里有最近的便笺和对话。重新打开对话，昨天写了一半、还没发出去的问题也在。

<picture>
  <source media="(max-width: 680px)" srcset="media/press/readme-zh-desk-small.webp">
  <img src="media/press/readme-zh-desk.webp" alt="书桌上的继续阅读停在 BERT 第 8 页，旁边是研究回顾入口。">
</picture>

只记得自己写过的一句话，却想不起出自哪篇论文？在书桌搜索框输入几个字，点**查找便笺**。

## 安装与数据

[PaperViz V0.0](https://github.com/ZEVIN17/PaperViz/releases/tag/v0.0.0) 支持搭载 Apple 芯片的 Mac 和 Windows x64。在 Mac 上打开 DMG，把 PaperViz 拖到「应用程序」。在 Windows 上运行 EXE，按提示安装。Mac 版使用临时签名，未经 Apple 公证。Windows 版未签名。遇到系统拦截，请保留安全设置。

- **留在本机。** 书库保存 PDF 副本、阅读位置、标注和便笺。断网也能全文检索、查词、识别扫描页。书库和备份没有单独加密，升级前请先[备份书库](docs/MIGRATION.md)。
- **全文翻译和 AI 问答需要接入服务。** 可以[分别选择](docs/connect/README.zh-CN.md#选择服务)本地模型、兼容 API 或 Codex、Claude Code 等客户端。即使客户端在本机运行，也可能把原文、图片和问题发给远程服务并产生费用。[查看各项功能会发送什么](PRIVACY.md#中文)。
- **沿用自己的资料库。** 单条便笺可导出 Markdown 或 PDF。要[同步到 Obsidian](docs/connect/README.zh-CN.md#把便笺送到-obsidian)，先预览再授权，自动同步覆盖整个书库，也包括归档便笺。还可以[从 Zotero 导入 PDF 副本](docs/connect/README.zh-CN.md#从-zotero-带入附件)，新建集合和添加题录需要分别授权。

## 开源与反馈

[从源码构建](docs/DEVELOPMENT.md) · [贡献指南](CONTRIBUTING.md) · [反馈问题](https://github.com/ZEVIN17/PaperViz/issues) · [报告安全问题](SECURITY.md) · [版本记录](CHANGELOG.md)

代码采用 [Apache-2.0](LICENSE)，[离线词典](docs/LEXICON.md)采用 CC BY-SA 4.0，原创练习论文采用 [CC0](https://creativecommons.org/publicdomain/zero/1.0/)。图中的论文摘录、裁切及标注取自 [Devlin 等人的 BERT 论文](https://aclanthology.org/N19-1423/)（© 2019 ACL，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）。[组件与字体许可](THIRD_PARTY.md)。
