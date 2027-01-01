# PaperViz V0.6

2027-01-01 · 构建标识 0.6.0

- 在设置中连接 Zotero 个人文库的一个集合，先预览，再单独授权双向同步。书桌上已有和新增的论文都在同步范围内。可将课题对应到一级子集合。
- 已有题录可以补附 PDF。比对文件内容后复用相同副本，同名或同 DOI 的不同版本留给你核对。中断后可继续，删除不会传到另一端。
- 支持暂停同步和清除授权。标注、便笺、问答与译文留在 PaperViz。原有的单次导入仍然可用。

2027-01-01 · Build 0.6.0

- Connect a personal Zotero collection, preview changes and opt in to two-way sync. This covers current and future papers on your desk. Optionally map projects to direct subcollections.
- Attach missing PDFs to existing references. PaperViz checks file contents before reusing a copy and asks you to review different versions with matching titles or DOIs. Interrupted work can resume. Deletions never propagate.
- Pause sync or clear its authorization. Annotations, notes, chats and translations stay in PaperViz. One-time import remains available.

# PaperViz V0.5

2027-01-01 · 构建标识 0.5.0

- 可为翻译和问答分别选择模型和推理档位。首次设置和模型设置支持保存多个常用问答模型，可在会话中切换。
- 自备 API 和本机服务支持 OpenAI 与 Anthropic Messages 两种格式。服务切换、取消和回复归属按会话隔离。
- 全文翻译按服务安排并行请求，优先处理当前页，并复用同一任务中经过校验的相同整批回复。可先读已有译文。纯测量值批次保留原样。
- 进度按已保存译文对应的原文字符数计算，原样保留的段落单列。修复公式较多时刚开始就显示大半完成的问题。
- 改进双语 PDF 和便笺导出、索引、扫描识字及书库恢复。恢复到独立书库会在切换之前校验原件和数据库。

2027-01-01 · Build 0.5.0

- Choose translation and chat models and reasoning levels separately. Save chat shortcuts at setup or in Settings, then switch within a conversation.
- Use OpenAI or Anthropic Messages for custom and local endpoints. Switching connections and cancelling requests respect conversation boundaries.
- Full-paper translation schedules requests by service and prioritizes the current page. It reuses verified, identical batches within one job and keeps standalone measurement batches intact. Completed passages can be read early.
- Translation progress now reflects the source length of saved translations. Equations and other unchanged passages appear separately, avoiding an initial jump on formula-heavy pages.
- Improved bilingual and note PDF exports, indexing, OCR and library recovery. Restoring into a separate library verifies the originals and database before switching.

# PaperViz V0.0

[中文指南](docs/GUIDE.zh-CN.md) · [English guide](docs/GUIDE.md)

- 课题夹可独立翻页，继续阅读和研究回顾始终可见。
- 将原句或图表放进便笺，点击页码回到出处。支持跨篇引用、便笺历史与导出。
- 右侧保留四个阅读工具。悬停或用键盘聚焦可查看名称和快捷键。
- 全文翻译在后台继续。数字和排版差异不再中断阅读。遇到空白、明显错段或明确拒译时才处理译文异常。
- 可选连接 Zotero、Obsidian、已有的模型服务及本机代理。

## English

- Browse project folders independently while recent reading and research recap stay in reach.
- Quote a passage or figure with a link back to its page. Combine sources, restore earlier notes and export your work.
- Hover or focus any of the four reading tools to see its name and shortcut.
- Full translations continue in the background. Differences in numbers or formatting no longer block progress. Empty, clearly misaligned or explicitly refused translations are handled separately.
- Connect Zotero, Obsidian, a local agent or a model provider when needed.
