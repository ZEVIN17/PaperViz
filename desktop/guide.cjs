'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')

// The optional public exercise stays compatible with its offline translation.
// This is a content identifier. A matching title grants no special behavior.
const practiceId = '0143f52c118d7fd04b488254864fbebf2bc141657c2ff007dbbba469ea6f856a'
const name = (lang) => 'PaperViz-Guide-' + (lang === 'zh' ? 'zh' : 'en') + '.pdf'
function guide(store, { lang, initial } = {}) {
  const state = store.get('starter')
  if (initial && state) return null
  const folders = store.get('folders') || []
  const fresh =
    !state &&
    !folders.length &&
    !store.db.prepare('SELECT id FROM papers WHERE id<>? LIMIT 1').get(practiceId)
  if (!fresh && initial) {
    store.set('starter', { initialized: true })
    return null
  }
  const zh = lang === 'zh'
  const folder = fresh
    ? { id: randomUUID(), name: zh ? 'PaperViz 入门' : 'Getting started', color: '#406354' }
    : folders.find((f) => f.id === state?.folder)
  const filename = name(lang)
  const bytes = fs.readFileSync(path.join(__dirname, '..', 'sample', filename))
  // Keep the folder, guide and seed marker in one transaction. A duplicate
  // import never restores, moves or renames an existing copy on the user's desk.
  return store.tx(() => {
    if (fresh) store.set('folders', [folder])
    const paper = store.importPDF(bytes, filename, {
      title: zh ? 'PaperViz 用户指南' : 'PaperViz User Guide',
      author: zh ? '从原文到便笺' : 'From paper to notes',
      manual: true,
      guide: true,
      guideLang: zh ? 'zh' : 'en',
      folder: folder?.id,
    })
    if (!state)
      store.set('starter', {
        initialized: true,
        folder: folder?.id,
        pristine: fresh ? fingerprint(paper, folder) : undefined,
      })
    return paper
  })
}
function fingerprint(paper, folder) {
  return require('node:crypto')
    .createHash('sha256')
    .update(JSON.stringify([paper, folder]))
    .digest('hex')
}
// A new device has its own built-in guide before the first restore. A duplicate
// hash must not silently suppress the incoming notes. Replace only the exact,
// never-opened starter row. A changed copy follows normal duplicate handling.
function restoreStarter(store, rows, local) {
  const state = store.get('starter')
  if (!state?.pristine || local.papers.length !== 1 || local.folders.length !== 1) return
  const [p] = local.papers
  if (!p.metadata.guide || state.pristine !== fingerprint(p, local.folders[0])) return
  if (!rows.papers.some((r) => r.id === p.id)) return
  if (
    store.db
      .prepare('SELECT 1 FROM records UNION ALL SELECT 1 FROM drafts UNION ALL SELECT 1 FROM pages LIMIT 1')
      .get()
  )
    return
  store.db.prepare('DELETE FROM papers WHERE id=?').run(p.id)
  store.db.exec("DELETE FROM settings WHERE key IN ('starter','folders')")
  local.papers = []
}
module.exports = { guide, practiceId, restoreStarter }
