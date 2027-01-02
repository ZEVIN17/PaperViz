'use strict'
// The catalog carries only the update. The installed app reads its own introduction.
module.exports = {
  '1.0.0': {
    update: {
      zh: ['在设置中连接常用模型。', '在书桌同步 Zotero 文献。', '点右上角信封，查看更新和技巧。'],
      en: [
        'Connect your preferred models in Settings.',
        'Sync Zotero papers from your desk.',
        'Click the envelope at the top right for updates and tips.',
      ],
    },
    intro: {
      zh: ['打开双语透镜，对照读原文。', '在论文问答中引用图表。', '在跨篇对读中保存便笺。'],
      en: [
        'Open Bilingual Lens to read the original and translation side by side.',
        'Cite a figure or table in Ask AI.',
        'Save a note in Compare passages.',
      ],
    },
  },
}
