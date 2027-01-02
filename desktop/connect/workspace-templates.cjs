'use strict'

// Every starter file belongs to its reader after creation. In particular,
// updating PaperViz or picking a different UI language never replaces one.
function templates(zh) {
  const text = (cn, en) => (zh ? cn : en)
  return {
    'Templates/Reading.md': text(
      '# 论文研读\n\n在 Notes 目录打开论文笔记。在「我的思考」下自由书写，保留 PaperViz 注释之间的内容供应用自动更新。点击页码可回到原文。\n\n## 研究疑问\n\n## 支持与反例\n\n## 下一步\n',
      '# Paper reading\n\nOpen a paper in Notes. Write below “My reflections”. Leave the material between PaperViz comments for automatic updates. Follow page links back to the paper.\n\n## Research question\n\n## Evidence and counterexamples\n\n## Next steps\n',
    ),
    'Templates/Topic.md': text(
      '# 研究主题\n\n## 我想回答的问题\n\n## 相关论文与页码\n\n## 一致与分歧\n\n## 下一次检验\n',
      '# Research topic\n\n## My question\n\n## Papers and pages\n\n## Agreement and disagreement\n\n## Next test\n',
    ),
    'Topics/Research.md': text(
      '# 我的研究主题\n\n在这里写下想追踪的问题。用 [[双括号]] 关联 Notes 中的论文，或复制 [主题模板](../Templates/Topic.md) 开始新的主题。\n',
      '# Research topics\n\nKeep questions to follow up here. Link papers in Notes with [[double brackets]] or copy the [topic template](../Templates/Topic.md) to start a new topic.\n',
    ),
    'Papers/Library.base': [
      'filters:',
      '  and:',
      '    - \'file.ext == "md"\'',
      '    - \'note["paperviz-id"] != null\'',
      'views:',
      '  - type: table',
      '    name: ' + text('论文索引', 'Paper index'),
      '    order:',
      '      - file.name',
      '      - file.folder',
      '      - paperviz-source',
      '      - paperviz-id',
      '      - file.mtime',
      '',
    ].join('\n'),
    'Start.md': text(
      '# PaperViz 研读空间\n\n每篇论文在 Notes 中有一份阅读笔记。查找「关联论文与便笺」可从两篇论文回到同一份对读记录。点击「阅读原文」或页码回到 PaperViz，打开关联的 Zotero 条目可核对出处。\n\n- [论文索引](Papers/Library.base) · 适用于启用了数据库功能的 Obsidian。原始 PDF 仍在 PaperViz 书库中。\n- [我的研究主题](Topics/Research.md) · 跨论文整理问题与证据。\n- [研读模板](Templates/Reading.md) · 记录疑问、反例和下一步。\n\n在「我的思考」下继续写作。两行 PaperViz 注释之间由应用更新，修改这部分会暂停同步。Images 保存便笺图片，Attachments 可放其它附件。\n',
      '# PaperViz reading space\n\nFind a reading note for each paper in Notes. Search for “Related papers and notes” to reach shared notes from either paper. Follow the paper or page links back to PaperViz. Open a linked Zotero item to check its source.\n\n- [Paper index](Papers/Library.base) · Uses Bases in Obsidian. Original PDFs stay in your PaperViz library.\n- [Research topics](Topics/Research.md) · Compare questions and evidence across papers.\n- [Reading template](Templates/Reading.md) · Record questions, counterexamples and next steps.\n\nContinue writing under “My reflections”. Edits between the two PaperViz comments pause sync. Images holds note images. Keep other files in Attachments.\n',
    ),
  }
}
module.exports = { templates }
