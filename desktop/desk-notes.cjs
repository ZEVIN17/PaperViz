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
function readNote(value) {
  let row
  try {
    row = JSON.parse(value)
  } catch {
    return
  }
  if (row?.deletedAt || row?.archived || typeof row?.html !== 'string') return
  return { title: text(row.title), topic: text(row.topic), body: visible(row.html) }
}
function searchable(note) {
  if (!note) return
  return { title: termFor(note.title), topic: termFor(note.topic), body: note.body.toLocaleLowerCase() }
}
function match(note, term) {
  if (!note || !term) return
  const { title, topic, body } = note
  const found = body.includes(term)
  if (found || topic.includes(term) || title.includes(term)) return { found }
}
// Only the search worker uses this cache. It never writes records. Read
// data_version and note rows in one transaction, so even a delete + reused
// rowid, an external restore, or a same-timestamp edit invalidates the view.
const readers = new WeakMap()
function workerNotes(db) {
  const revision = db.prepare('PRAGMA data_version')
  const load = db.prepare("SELECT value FROM records WHERE rowid=? AND kind='note'")
  load.setReturnArrays(true)
  const notes = new Map()
  let version, bytes, order
  function read(record) {
    if (notes.has(record)) return notes.get(record)
    const value = load.get(record)?.[0]
    const note = searchable(readNote(value))
    // Retain only visible text. Large notes still participate without eviction loops.
    const cost = 160 + (note ? 2 * (note.title.length + note.topic.length + note.body.length) : 0)
    if (bytes + cost <= 8 * 1024 * 1024 && notes.size < 12000) {
      // A short V8 substring can pin the entire JSON payload (including images).
      if (note && value.length > cost)
        for (const key of ['title', 'topic', 'body'])
          note[key] = Buffer.from(note[key], 'utf16le').toString('utf16le')
      notes.set(record, note)
      bytes += cost
    }
    return note
  }
  // Cache only the sorted SQLite rowids of valid, unfiltered note keys.
  // A filtered view or an oversized library keeps streaming from SQLite.
  function* ordered(rows) {
    if (order) return yield* order
    let ids = order === null ? null : []
    for (const record of rows) {
      if (ids?.length === 12000) ids = null
      ids?.push(record)
      yield record
    }
    order = ids
  }
  readers.set(db, { read, ordered })
  let previous, term
  db.function('pv_note_at', { directOnly: true }, (record, q) => {
    if (q.length > 1024) return Number(!!match(read(record), termFor(q)))
    if (q !== previous) {
      previous = q
      term = termFor(q)
    }
    return Number(!!match(read(record), term))
  })
  return () => {
    const current = revision.get().data_version
    if (version !== current) {
      notes.clear()
      order = undefined
      bytes = 0
      version = current
    }
  }
}
const registrations = new WeakSet()
function matchingNotes(db) {
  if (readers.has(db)) return "SELECT DISTINCT paper FROM records WHERE kind='note' AND pv_note_at(rowid,?)"
  if (!registrations.has(db)) {
    db.function('pv_note_contains', { deterministic: true, directOnly: true }, (value, q) =>
      Number(!!match(searchable(readNote(value)), termFor(q))),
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
  function* records() {
    const rows = db.prepare(`SELECT r.rowid AS record,r.id FROM records r
      JOIN papers p ON p.id=r.paper WHERE ${filter.join(' AND ')}
      ORDER BY r.updated DESC,r.rowid DESC`)
    rows.setReturnArrays(true)
    for (const [record, id] of rows.iterate(...args)) if (validKey(id)) yield record
  }
  const load = db.prepare(`SELECT r.value,r.paper AS owner,r.id,p.title AS paperTitle
    FROM records r JOIN papers p ON p.id=r.paper WHERE r.rowid=?`)
  const cache = readers.get(db)
  const keys = cache && !entry && !folder && !loose ? cache.ordered(records()) : records()
  const items = []
  let count = 0
  for (const record of keys) {
    const data = cache ? null : load.get(record)
    const raw = data && readNote(data.value)
    const hit = match(cache ? cache.read(record) : searchable(raw), term)
    if (!hit) continue
    const { found } = hit
    if (count++ < offset || items.length >= 30) continue
    // Only the visible page needs the original spelling. Its snapshot is
    // already loaded here to verify the version before opening a note.
    const { value, owner, id, paperTitle } = data || load.get(record)
    const version = createHash('sha256').update(value).digest('hex')
    if (entry) return version === entry.version ? { owner, id, kind: 'note', found } : null
    const { title, topic, body } = raw || readNote(value)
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
module.exports = { findNotes, matchingNotes, workerNotes }
