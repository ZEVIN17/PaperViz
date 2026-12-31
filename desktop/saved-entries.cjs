'use strict'
const { iterate } = require('./lens.cjs')
const md = require('./lens-markdown.cjs')
const { createHash, randomUUID } = require('node:crypto')
const fs = require('node:fs')

// Consume one SQLite statement (a consistent snapshot), holding one page
// at a time. No query contents, paths or persistent secondary index are logged.
function scan(db, q, visit) {
  const key = q.trim().normalize('NFC').toLowerCase()
  const digest = createHash('sha256')
  let count = 0
  for (const row of iterate(db, false, false)) {
    if (
      key &&
      ![row.text, row.answer, row.explanation, row.title]
        .join(' ')
        .normalize('NFC')
        .toLowerCase()
        .includes(key)
    )
      continue
    digest.update(JSON.stringify(row)).update('\n')
    visit(row, count++)
  }
  return { count, version: digest.digest('hex') }
}
function savedPage(db, { q = '', offset = 0 }) {
  const limit = 40
  if (!Number.isSafeInteger(offset) || offset < 0 || offset % limit !== 0) throw Error('Invalid page')
  const items = []
  const meta = scan(db, q, (row, i) => {
    // Keep the first page as the fallback until the requested row exists.
    if (i === offset) items.length = 0
    if (items.length < limit) items.push(row)
  })
  return { q, items, offset: offset >= meta.count ? 0 : offset, ...meta }
}
function exportSaved(db, { q = '', version, lang, file }) {
  const t = (zh, en) => (lang === 'zh' ? zh : en)
  const temp = file + '.' + randomUUID() + '.tmp'
  let fd = fs.openSync(temp, 'wx', 0o600)
  try {
    const write = (bytes) => fs.writeFileSync(fd, bytes)
    write(md.heading(t('收藏的词句', 'Saved entries')))
    const state = scan(db, q, (row, i) => write((i ? md.separator : '') + md.entry(row, t)))
    if (!state.count || state.version !== version)
      throw Error(
        t('收藏已变化，请重新打开收藏再导出。', 'Entries changed. Reopen saved entries before exporting.'),
      )
    write('\n')
    fs.fsyncSync(fd)
    fs.closeSync(fd)
    fd = null
    fs.renameSync(temp, file)
    return state.count
  } finally {
    if (fd !== null) fs.closeSync(fd)
    fs.rmSync(temp, { force: true })
  }
}
module.exports = { savedPage, exportSaved }
