'use strict'
// The app and the offline preview share the same wording. The feed supplies only plain text.
const label = require('./version-label.cjs')

function releaseCopy(kind, version, content, lang) {
  const zh = lang === 'zh'
  const name = 'PaperViz ' + label(version)
  const lines = content?.[zh ? 'zh' : 'en']
  if (kind === 'intro')
    return {
      title: zh ? '欢迎使用 ' + name : 'Welcome to ' + name,
      lines,
      action: zh ? '打开用户指南' : 'Open user guide',
    }
  return {
    title: name + (zh ? ' 已发布' : ' is available'),
    lines: lines || [zh ? '更新前，请先备份书库。' : 'Back up your library before updating.'],
    action: zh ? '查看更新' : 'View update',
    later: zh ? '稍后提醒' : 'Remind me later',
  }
}

function localCopy(key, code, lang, { web, error } = {}) {
  const t = (zh, en) => (lang === 'zh' ? zh : en)
  const settings = (title, body) => ({ title, body, action: t('查看设置', 'Review settings') })
  if (key === 'zotero') {
    if (code === 'paused') {
      if (web)
        return settings(
          t('Zotero 云端同步已暂停', 'Zotero cloud sync is paused'),
          t(
            '在设置中恢复同步，继续更新云端文献。',
            'Resume sync in Settings to update your online library.',
          ),
        )
      return {
        title: t('Zotero 同步已暂停', 'Zotero sync is paused'),
        body: t('请打开 Zotero，继续同步文献。', 'Open Zotero to keep your papers in sync.'),
        action: t('恢复同步', 'Resume sync'),
        resume: true,
      }
    }
    if (code === 'offline') {
      if (error === 'storage')
        return settings(
          t('无法访问 Zotero 附件', 'Zotero attachments are unavailable'),
          t('请检查附件目录是否可用。', 'Check that you can open the attachment folder.'),
        )
      return settings(
        t('暂时无法连接 Zotero', 'Zotero is offline'),
        web
          ? t('请检查网络连接，再试一次。', 'Check your internet connection and try again.')
          : t('请打开 Zotero，并允许本机应用通信。', 'Open Zotero and allow local apps to connect.'),
      )
    }
    if (code === 'approval')
      return settings(
        t('Zotero 同步待授权', 'Zotero sync needs your permission'),
        t('请在设置中核对同步范围并授权。', 'Review the sync scope in Settings and grant access.'),
      )
    if (code === 'conflict')
      return settings(
        t('Zotero 同步有冲突', 'Zotero sync conflict'),
        t('请在「连接与同步」中核对两边的改动。', 'Compare the changes in Connection & sync.'),
      )
    return settings(
      t('Zotero 同步待核对', 'Zotero sync needs review'),
      t('请在「连接与同步」中查看详情。', 'Open Connection & sync to review the details.'),
    )
  }
  if (code === 'paused')
    return settings(
      t('笔记删除待确认', 'Note deletion needs review'),
      t('在「设置 → Obsidian」中核对笔记改动。', 'Review your note in Settings → Obsidian.'),
    )
  if (code === 'offline')
    return settings(
      t('暂时无法打开笔记库', 'Your notes folder is unavailable'),
      t('请在「设置 → Obsidian」中检查笔记目录。', 'Check the notes folder in Settings → Obsidian.'),
    )
  if (code === 'conflict')
    return settings(
      t('笔记有不同版本', 'Note versions differ'),
      t('在「设置 → Obsidian」中对照两份笔记。', 'Compare both copies in Settings → Obsidian.'),
    )
  return settings(
    t('笔记位置有变化', 'A note may have moved'),
    t('请在「设置 → Obsidian」中核对文件位置。', 'Check the file location in Settings → Obsidian.'),
  )
}

module.exports = { releaseCopy, localCopy }
