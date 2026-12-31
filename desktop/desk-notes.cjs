'use strict'
// Shared by local desk search and its opt-in note results. Never add
// note text to the main library listing, remote catalog or tool permissions.
const validKey = require('./record-id.cjs')
const { text, snippet, cleanText } = require('./entry-text.cjs')
const { createHash } = require('node:crypto')
const inline = /<\/?(?:b|strong|i|em|a|span|font|mark|u|code|s)\b[^>]*>/gi
function visible(html) {
  return cleanText(html.replace(inline, '').replace(/&nbsp;|&#160;|&#xA0;/gi, ' '))
}
const termFor = (q) => q.trim().replace(/\s+/gu, ' ').toLocaleLowerCase()
function match(value, term) {
  let row
  try {
    row = JSON.parse(value)
  } catch {
    return
  }
  if (!term || row?.deletedAt || row?.archived || typeof row?.html !== 'string') return
  const topic = text(row.topic)
  const body = visible(row.html)
  const found = body.toLocaleLowerCase().includes(term)
  const title = text(row.title)
  if (found || termFor(topic).includes(term) || termFor(title).includes(term))
    return { title, topic, body, found }
}
const registrations = new WeakSet()
function matchingNotes(db) {
  if (!registrations.has(db)) {
    db.function('pv_note_contains', { deterministic: true, directOnly: true }, (value, q) =>
      Number(!!match(value, termFor(q))),
    )
    registrations.add(db)
  }
  return "SELECT DISTINCT paper FROM records WHERE kind='note' AND pv_note_contains(value,?)"
}
function findNotes(db, { q, folder, loose, offset = 0, entry }) {
  if (
    typeof q !== 'string' ||
    !q.trim() ||
    !q.isWellFormed() ||
    q.includes('\0') ||
    (folder != null && (typeof folder !== 'string' || !folder)) ||
    !Number.isSafeInteger(offset) ||
    offset < 0
  )
    throw Error('Invalid note search / 无效的便笺检索')
  if (entry && (!validKey(entry.id) || !/^[a-f0-9]{64}$/.test(entry.owner))) return null
  const term = termFor(q)
  const filter = ["r.kind='note'", 'p.deleted=0']
  const args = []
  if (entry) {
    filter.push('r.paper=? AND r.id=?')
    args.push(entry.owner, entry.id)
  }
  if (folder) {
    filter.push("json_extract(p.metadata,'$.folder')=?")
    args.push(folder)
  } else if (loose) filter.push("coalesce(json_extract(p.metadata,'$.folder'),'')=''")
  // Order keys, not HTML blobs. A note can contain several embedded figures.
  const rows = db.prepare(`SELECT r.rowid AS record,p.title AS paperTitle FROM records r
    JOIN papers p ON p.id=r.paper WHERE ${filter.join(' AND ')}
    ORDER BY r.updated DESC,r.rowid DESC`)
  const load = db.prepare('SELECT paper AS owner, id, value FROM records WHERE rowid=?')
  const items = []
  let count = 0
  for (const { record, paperTitle } of rows.iterate(...args)) {
    const { owner, id, value } = load.get(record)
    if (!validKey(id)) continue
    const hit = match(value, term)
    if (!hit) continue
    const { title, topic, body, found } = hit
    if (count++ < offset || items.length >= 30) continue
    const version = createHash('sha256').update(value).digest('hex')
    if (entry) return version === entry.version ? { owner, id, kind: 'note', found } : null
    items.push({
      owner,
      id,
      version,
      paperTitle,
      topic: snippet(topic, term),
      title: snippet(title, term),
      excerpt: snippet(body, found ? term : undefined),
    })
  }
  return entry ? null : { items, count, offset }
}
module.exports = { findNotes, matchingNotes }
