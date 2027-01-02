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
  跟着向导一键配置笔记和文献，拖入 PDF 就能读。
</p>

<p align="center">
  <a href="https://zevin17.github.io/PaperViz/"><picture>
    <source media="(prefers-color-scheme: dark)" srcset="media/press/brand-site-zh-CN-dark.png">
    <img alt="前往 PaperViz 官网看演示、下载安装包" width="234" src="media/press/brand-site-zh-CN.png">
  </picture></a><br>
  <a href="https://github.com/ZEVIN17/PaperViz/releases/download/v1.0/PaperViz-V1.0-mac-arm64.dmg">Mac（Apple 芯片）</a> · <a href="https://github.com/ZEVIN17/PaperViz/releases/download/v1.0/PaperViz-V1.0-win-x64.exe">Windows x64</a> · <a href="#安装与数据">让 AI 帮我安装</a> · <a href="docs/GUIDE.zh-CN.md">指南</a>
</p>

<p align="center">
  <a href="https://zevin17.github.io/PaperViz/"><img width="720" src="media/press/PaperViz-Hero-16x9-zh-CN.webp" alt="前往 PaperViz 官网。左侧是 BERT 第 3 页的图 1，右侧便笺里保留着原图、题注和页码。"></a>
</p>

<p align="center">
  <a href="#轻松上手">轻松上手</a> · <a href="#阅读工具">阅读工具</a> · <a href="#跨篇对读">跨篇对读</a> · <a href="#连接常用工具">工具连接</a> · <a href="#安装与数据">安装与数据</a>
</p>

**V1.0** · 在设置中连接常用模型和 Zotero，从两篇论文打开同一张对读便笺。点书桌右上角的信封，查看更新与技巧。[升级前备份](docs/MIGRATION.md)

## 轻松上手

第一次打开 PaperViz，点 **开始设置**，选好字号和书库位置。喜欢暖色纸张，选「经典书房」。习惯晚上读论文，试试「数字暗房」。

<p align="center">
  <a href="evidence/vzero/showcase/zh-space.png"><img width="620" src="media/press/tour-zh-setup.webp" alt="阅读空间设置中的经典书房、数字暗房和跟随系统三种外观，以及字号和本地书库选项。"></a>
</p>

在 **笔记与文献** 选好目录和集合，点 **确认连接**。同步前先核对范围和复制量。也可以稍后设置。

<p align="center">
  <img width="620" src="docs/connect/zh-link.png" alt="本地笔记已同步。Zotero 已连接，选择目录后可以预览。">
</p>

### 从书桌开始读，明天接着看

按研究方向建几个课题夹，把 PDF 拖进去就能读。无需注册，也不用装插件。手边还没有论文？翻开[内置指南](sample/PaperViz-Guide-zh.pdf)，试试高亮、划词和引用。

<p align="center">
  <a href="evidence/vzero/showcase/zh-desk.png"><picture>
    <source media="(max-width: 680px)" srcset="media/press/tour-zh-desk-small.webp">
    <img width="720" src="media/press/tour-zh-desk.webp" alt="书桌按课题整理论文。BERT 停在第 8 页，旁边是研究回顾入口。">
  </picture></a>
</p>

昨天读到 BERT 第 8 页，今天点 **继续阅读** 里的标题就能回到那里。想找当时写到一半的问题？打开 **研究回顾**，最近的便笺、对话和提问草稿都在。

## 阅读工具

打开 [BERT 原文](https://aclanthology.org/N19-1423.pdf)，左边读论文，右边换工具。拖动中线给图表多留点空间，再点一次当前工具，就能收起侧栏。

### 灵感便笺 · 在图下面写下第一个问题

第 3 页的图 1 画出了 BERT 的两项预训练任务。在 **论文视界** 里点 **引用到便笺**，图、题注和页码就一起存好了。在图下写一句「如果去掉下一句预测，哪些任务受影响最大？」

<p align="center">
  <a href="evidence/vzero/showcase/zh-note.png"><picture>
    <source media="(max-width: 680px)" srcset="media/press/tour-zh-notes-small.webp">
    <img width="720" src="media/press/tour-zh-notes.webp" alt="BERT 第 3 页的图 1 和便笺并排显示。图下保留了题注、p. 3 回链和读者写下的问题。">
  </picture></a>
</p>

读到后面的实验结果时，点便笺里的 **p. 3** 就能回看这张图。选中正文里的句子，点 **引用**，也能把它放进同一份便笺。

### 双语透镜 · 查一个词，或对照读完整篇

读到第 8 页的 *bidirectional*，选中它，点 **翻译**。右侧的本机词典给出「双向」，左边的原句还在眼前。断网也能查。

<p align="center">
  <a href="evidence/vzero/showcase/zh-translate.png"><img width="650" src="media/press/tour-zh-word.webp" alt="左侧原文高亮了 bidirectional，右侧本机词典显示音标、词性和中文释义「双向」。"></a>
</p>

接入翻译服务后，可以先试译一段，也可以翻译全文。PaperViz 会优先处理当前页，并按服务能力并行翻译。进度按已保存译文对应的原文长度计算，原样保留的公式等段落单列。点 **先读译文** 就能边译边看，完成后可[导出双语 PDF](docs/TRANSLATION.zh-CN.md)。

<details>
<summary>看看双语对照时，图表和题注怎么排</summary>

<p align="center">
  <img width="720" src="media/press/tour-zh-parallel.webp" alt="练习论文第 3 页的英文原文和中文译页。两侧的流程图、题注和数据表上下对应。">
</p>

这里用 PaperViz 自制的练习论文和配套译文展示排版。遇到公式或密集表格，记得对照原页核实数字和单位。

</details>

### 论文视界 · 看表 5，不用来回翻页

选中正文里的「Table 5」，点 **在视界中查看**。右侧展开原表、题注和相关段落，左边仍停在刚读的那一行。

<p align="center">
  <a href="evidence/vzero/showcase/zh-vision.png"><picture>
    <source media="(max-width: 680px)" srcset="media/press/tour-zh-table-small.webp">
    <img width="720" src="media/press/tour-zh-table.webp" alt="两处界面特写。表 5 的 MNLI-m 列选中了 84.4 和 83.9，核算区显示 84.4 − 83.9 = 0.5。">
  </picture></a>
</p>

点 **核算**，在 MNLI-m 一列选中 **84.4** 和 **83.9**，两行准确率相差 **0.5 个百分点**。把结果引用到刚才的便笺，点 **p. 8** 回表 5，点 **p. 3** 回图 1。

### 研读助手 · 带着表格追问

> SQuAD 的 F1 从 88.5 降到 77.8。这 10.7 分都能归因于去掉「下一句预测」吗？

选中表注就能起草问题。模型支持图片时，还可以框出相关几行。发送前，先看一眼提问框里附了哪些材料。

<p align="center">
  <a href="evidence/vzero/showcase/zh-chat.png"><picture>
    <source media="(max-width: 680px)" srcset="media/press/tour-zh-chat-small.webp">
    <img width="720" src="media/press/tour-zh-chat.webp" alt="研读助手里的提问草稿附有表 5 的原文和图片，正在询问该比较哪两行。">
  </picture></a>
</p>

<details>
<summary>自己核对一下，应该比较哪两行？</summary>

**看前两行。** 第一行是 BERT BASE，第二行是 No NSP，SQuAD F1 从 88.5 变成 87.9，相差 **0.6 分**。第三行还把双向模型换成了从左到右的模型，所以不能把 10.7 分全算在去掉下一句预测上。

[跟着图 1 和表 5 做一次完整练习](docs/BERT.md#中文)

</details>

收到回答后，点引用的页码回到原文。核实后，再把有用的回答 **采纳到便笺**。

## 跨篇对读

一篇说「增强」，另一篇却说「减弱」。按 <kbd>⌘K</kbd>（Windows 用 <kbd>Ctrl+K</kbd>）跨篇搜索同一个关键词，用 <kbd>Shift</kbd> + <kbd>Enter</kbd> 保留选段，把两篇的原话并排看。

<p align="center">
  <img width="720" src="media/press/tour-zh-compare.webp" alt="跨篇对读的示例搜索。两段都提到 anchor，左边写 strengthens，右边写 weakens。">
</p>

点 **存为对读便笺**，把判断写在两段引文下面。下次从任一篇的 **全部便笺** 都能找到它，点页码分别回到两篇论文。

## 连接常用工具

### Zotero · 在书桌与集合之间双向同步

保持 Zotero 运行并允许本机通信，在书桌点 **Zotero → 检索 Zotero**。按题名或作者找到论文，确认附件后[导入 PDF 副本](docs/connect/README.zh-CN.md#从-zotero-带入附件)。新建集合和添加题录需要分别授权。

想在书桌管理文献，选[完整管理](docs/connect/README.zh-CN.md#双向同步论文和-pdf)，确认集合后点 **授权并同步**。可选同步回收、恢复、便笺与标注。只想同步 PDF 和题录，选 **双向同步**。本机自动同步，网页手动同步。

<p align="center">
  <img width="720" src="media/press/tour-zh-zotero.webp" alt="书桌上的 Zotero 入口和设置助手中的 Zotero 个人文库检测选项。">
</p>

### Obsidian · 回到熟悉的笔记库接着写

先[预览同步范围](docs/connect/README.zh-CN.md#把便笺送到-obsidian)，再开启自动同步。PaperViz 会为每篇论文整理一份 Markdown，更新阅读位置和便笺。你可以在「我的思考」下面继续写。

<p align="center">
  <img width="620" src="media/press/tour-zh-sync.webp" alt="Obsidian 设置中的自动同步状态、预览同步范围和一篇已同步的练习论文。">
</p>

自动同步涵盖整个书库，包括归档便笺。只想带走一条？单独导出 Markdown 或 PDF 即可。

### 模型服务

在 **设置 → 模型服务** 选择 **WorkBuddy** 或 **Antigravity**，点 **一键连接**。缺少官方组件时按提示下载。DSH NEXT 在 **DSH** 中选择。

可连接 Codex、Claude Code、Google Antigravity、DSH、WorkBuddy、OpenCode、本地模型，以及兼容 OpenAI 或 Anthropic Messages 的自定义接口。首次设置或在设置中，[分别选择翻译和问答模型](docs/connect/README.zh-CN.md#选择服务)，同一服务下也能分开选。把常用问答模型存好，读图、核对数据或讨论结论时可在对话中切换。

<p align="center">
  <a href="evidence/vzero/showcase/zh-agent.png"><img width="620" src="media/press/tour-zh-agent.webp" alt="研读助手设置中列出了 Codex、Claude Code、本地模型和自备 API 等选项。检测到 Codex 后仍需授权。"></a>
</p>

## 安装与数据

**让 AI 帮我安装**　把这句话发给能安装软件、操作桌面的助手。

```text
帮我从 GitHub 下载安装 PaperViz，并完成默认配置。首次安装时，允许连接你当前已登录的本机客户端，用你的模型配置问答和翻译，并核验两项设置。请按官方指南执行 https://github.com/ZEVIN17/PaperViz/blob/main/INSTALL.md
```

首次安装时，助手会用已登录的本机客户端配置问答和翻译。没有模型账号也能安装并阅读《用户指南》。升级保留书库、授权和模型选择。[安装技能](integrations/paperviz-install/SKILL.md)

| [PaperViz](https://github.com/ZEVIN17/PaperViz/releases/latest) | 安装方式 |
| --- | --- |
| [Mac（Apple 芯片） · DMG](https://github.com/ZEVIN17/PaperViz/releases/download/v1.0/PaperViz-V1.0-mac-arm64.dmg) | 打开 DMG，把 PaperViz 拖到「应用程序」 |
| [Windows x64 · EXE](https://github.com/ZEVIN17/PaperViz/releases/download/v1.0/PaperViz-V1.0-win-x64.exe) | 运行 EXE，按提示安装 |

[版本说明与校验文件](https://github.com/ZEVIN17/PaperViz/releases/tag/v1.0) · [升级与恢复](docs/MIGRATION.md)

- **留在本机。** 书库保存 PDF 副本、阅读位置、标注和便笺。断网也能全文检索、查词、识别扫描页。书库和备份没有单独加密，升级前请先[备份书库](docs/MIGRATION.md)。
- **全文翻译和 AI 问答需要接入服务。** 即使客户端在本机运行，也可能把原文、图片和问题发给远程服务并产生费用。[查看各项功能会发送什么](PRIVACY.md#中文)。

## 开源与反馈

[从源码构建](docs/DEVELOPMENT.md) · [贡献指南](CONTRIBUTING.md) · [反馈问题](https://github.com/ZEVIN17/PaperViz/issues) · [报告安全问题](SECURITY.md) · [版本记录](CHANGELOG.md)

代码采用 [Apache-2.0](LICENSE)，[离线词典](docs/LEXICON.md)采用 CC BY-SA 4.0，原创练习论文采用 [CC0](https://creativecommons.org/publicdomain/zero/1.0/)。图中的论文摘录、裁切及标注取自 [Devlin 等人的 BERT 论文](https://aclanthology.org/N19-1423/)（© 2019 ACL，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）。[组件与字体许可](THIRD_PARTY.md)。
