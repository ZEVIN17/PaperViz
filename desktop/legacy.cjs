'use strict'
// A web export can have one copy of a paper per project. A content hash owns
// the PDF, not its notes. Group rows from THIS backup before checking what
// belongs to the local reader. Never merge into an edited local version.
const { randomUUID, createHash } = require('node:crypto')
const fs = require('node:fs')
const valid = require('./record-id.cjs')
const digest = (data) => createHash('sha256').update(data).digest('hex')
const text = (s) => (typeof s === 'string' ? s : '')
function pdf(raw) {
  const bytes = Buffer.from(text(raw), 'base64')
  if (!bytes.subarray(0, 1024).includes('%PDF-')) throw Error('Missing PDF / 旧站原件或译本缺失')
  return bytes
}
function allocator() {
  const seen = new Set()
  return (raw) => {
    let id = raw == null ? '' : String(raw)
    if (!id.trim() || !valid(id) || seen.has(id)) id = randomUUID()
    seen.add(id)
    return id
  }
}
function projects(store, list) {
  const folders = store.get('folders') || []
  const mapped = new Map()
  for (const f of list) {
    if (f.id == null || !text(f.name).trim() || mapped.has(f.id))
      throw Error('Ambiguous web collection / 旧站课题编号重复或信息不完整')
    const id = String(f.id)
    let folder = folders.find((x) => x.id === id && x.name === f.name)
    if (!folder) folder = folders.find((x) => x.webId === f.id && x.name === f.name)
    if (!folder) {
      const next = valid(id) && !folders.some((x) => x.id === id) ? id : randomUUID()
      folder = { id: next, name: f.name, color: text(f.color) || '#406354', webId: f.id }
      folders.push(folder)
    }
    mapped.set(f.id, folder)
  }
  store.set('folders', folders)
  return mapped
}
function restoreRows(store, paper, rows, origins) {
  const noteId = allocator(),
    chatId = allocator(),
    markId = allocator()
  const marks = [],
    editions = new Set()
  rows.forEach((row, i) => {
    const origin = origins[i]
    const topic = origin.collection || origin.title
    const source = { legacySource: origin, ...(topic && { topic }) }
    for (const note of row.notes || []) {
      if (typeof note.content !== 'string')
        throw Error('Convert web notes to HTML / 请先将旧站便笺转为 HTML')
      store.save(paper, 'note', noteId(note.id), {
        ...source,
        title: text(note.title) || origin.title,
        html: note.content,
      })
    }
    for (const c of row.sessions || []) {
      if (!Array.isArray(c.messages)) throw Error('Invalid web conversation / 旧站会话格式无效')
      store.save(paper, 'chat', chatId(c.id), { ...source, messages: c.messages, title: text(c.title) })
    }
    for (const h of row.highlights || []) {
      marks.push({
        ...h,
        id: markId(h.id),
        legacySource: origin,
        rects: (h.rects || []).map((r) => ({
          ...r,
          page: h.page_number ?? r.page,
          x: r.x ?? r.left,
          y: r.y ?? r.top,
          w: r.w ?? r.width,
          h: r.h ?? r.height,
        })),
      })
    }
    if (row.translation) {
      const bytes = pdf(row.translation)
      const key = digest(bytes)
      if (!editions.has(key)) {
        store.save(paper, 'legacy', editions.size ? key : 'pdf', {
          ...source,
          data: bytes.toString('base64'),
        })
        editions.add(key)
      }
    }
  })
  store.save(paper, 'marks', 'all', { items: marks })
}
function legacy(store, pack, summary) {
  const groups = new Map()
  for (const p of pack.papers) {
    const id = digest(pdf(p.pdf))
    if (p.sha256 && id !== p.sha256) throw Error('PDF fingerprint mismatch / 旧站原件指纹不符')
    if (!groups.has(id)) groups.set(id, [])
    groups.get(id).push(p)
  }
  const created = []
  try {
    return store.tx(() => {
      const folders = projects(store, pack.projects || [])
      let imported = 0
      for (const [hash, rows] of groups) {
        if (store.item(hash)) {
          if (summary) summary.skipped += rows.length
          continue
        }
        const main = rows[0]
        const origins = rows.map((p) => ({
          id: p.id,
          project: p.project_id,
          title: text(p.title),
          author: text(p.author),
          collection: folders.get(p.project_id)?.name || '',
        }))
        const file = store.file(hash)
        if (fs.existsSync(file)) store.read(hash)
        else created.push(hash)
        const paper = store.importPDF(pdf(main.pdf), origins[0].title || hash.slice(0, 12), {
          folder: folders.get(main.project_id)?.id ?? null,
          legacy: main.id,
          author: origins[0].author,
          legacySources: origins,
          manual: !!origins[0].title,
        })
        restoreRows(store, paper.id, rows, origins)
        imported++
        if (summary) summary.combined += rows.length - 1
      }
      return imported
    })
  } catch (e) {
    for (const id of created) fs.rmSync(store.file(id), { force: true })
    throw e
  }
}
module.exports = legacy
