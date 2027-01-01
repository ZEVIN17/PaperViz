'use strict'
// A record is always identified by all three SQL columns. Imported JSON cannot
// redirect a future edit to another paper or another entry with the same id.
// A worker opening note history needs neither the chat journal nor recovery.
let journal, recovery
const composer = () => (journal ??= require('./composer.cjs'))
const damagedChat = (row) => (recovery ??= require('./chat-recovery.cjs')).damagedChat(row)
const { randomUUID } = require('node:crypto')
const validKind = (k) => k === 'note' || k === 'chat'
const validKey = require('./record-id.cjs')
const statements = new WeakMap()
// Only two fixed point lookups are cached on any connection.
function cached(db, sql) {
  let map = statements.get(db)
  if (!map) {
    map = new Map()
    statements.set(db, map)
  }
  if (!map.has(sql)) map.set(sql, db.prepare(sql))
  return map.get(sql)
}
function check(paper, kind) {
  if (!validKind(kind) || typeof paper !== 'string' || !/^[0-9a-f]{64}$/.test(paper))
    throw Error('Invalid reading record')
}
function decode(db, r) {
  const value = JSON.parse(r.value)
  const raw = r.kind === 'chat' ? composer().merge(db, r, value) : value
  return {
    ...raw,
    id: r.id,
    owner: r.paper,
    updatedAt: raw?.updatedAt || r.updated,
    stamp: raw?.stamp || r.updated,
  }
}
function entries(db, paper, kind, id) {
  check(paper, kind)
  if (id != null) {
    if (!validKey(id)) throw Error('Invalid record id')
    const r = cached(db, 'SELECT rowid,* FROM records WHERE paper=? AND kind=? AND id=?').get(
      paper,
      kind,
      id,
    )
    return r ? decode(db, r) : null
  }
  return db
    .prepare('SELECT rowid,* FROM records WHERE paper=? AND kind=? ORDER BY updated DESC, rowid DESC')
    .all(paper, kind)
    .map((r) => decode(db, r))
}
// A partial window can omit an older, archived or trashed recovery copy.
// Look up that relationship only for damaged originals, once per paper and
// operation. The caller must be on the search worker for the full scan.
function replacements(db) {
  const byPaper = new Map()
  return (row) => {
    if (!row || !damagedChat(row)) return false
    const paper = row.owner
    if (!byPaper.has(paper)) {
      const sources = new Set()
      const query = db.prepare(`SELECT rowid,* FROM records WHERE paper=? AND kind='chat'
        AND json_type(value,'$.recoveredFrom')='text'`)
      for (const r of query.iterate(paper)) {
        const copy = decode(db, r)
        if (copy.id !== copy.recoveredFrom && !damagedChat(copy)) sources.add(copy.recoveredFrom)
      }
      byPaper.set(paper, sources)
    }
    return byPaper.get(paper).has(row.id)
  }
}
// Keep the selected record available immediately. On a paper with many
// sessions or images, materialize the directory in the search worker only
// when the user opens it. Size uses SQLite's BLOB/TEXT length metadata.
function opening(db, paper, kind, preferred, defer) {
  check(paper, kind)
  // The explicit kind list lets SQLite use the partial record_window index.
  const head = db
    .prepare(
      `SELECT id,octet_length(value) bytes FROM records
    WHERE paper=? AND kind=? AND kind IN ('note','chat') ORDER BY updated DESC,rowid DESC${defer ? ' LIMIT 25' : ''}`,
    )
    .all(paper, kind)
  if (head.length < 3 || (head.length <= 24 && head.reduce((sum, r) => sum + r.bytes, 0) < 2 * 1024 * 1024))
    return { entries: entries(db, paper, kind), partial: false }
  let selected = preferred && head.find((x) => x.id === preferred)
  if (defer && head.length === 25 && !selected && validKey(preferred))
    selected = cached(
      db,
      'SELECT id,octet_length(value) bytes FROM records WHERE paper=? AND kind=? AND id=?',
    ).get(paper, kind, preferred)
  const candidates = selected ? [selected, ...head.filter((x) => x !== selected)] : head
  const replaced = replacements(db)
  const loaded = []
  let live = 0,
    size = 0
  let scanned = 0
  for (const { id, bytes } of candidates) {
    // A long run of archived sessions can otherwise parse the entire
    // database in the main process. Continue on the existing search worker.
    if (defer && scanned >= 6) return defer()
    scanned++
    const row = entries(db, paper, kind, id)
    if (!row || row.archived || row.deletedAt) continue
    if (kind === 'chat') {
      if (defer && damagedChat(row)) return defer()
      if (!defer && replaced(row)) continue
    }
    const readable = kind === 'note' ? typeof row.html === 'string' : Array.isArray(row.messages)
    if (readable) live++
    loaded.push(row)
    size += bytes
    if (live >= 3 || (live && size >= 512 * 1024)) break
  }
  return { entries: loaded, partial: loaded.length !== head.length }
}
function revisions(db, paper, id) {
  check(paper, 'note')
  return db
    .prepare(
      "SELECT id,value FROM records WHERE paper=? AND kind='revision' AND json_extract(value,'$.noteId')=? ORDER BY updated DESC,rowid DESC",
    )
    .all(paper, id)
    .map((r) => ({ ...JSON.parse(r.value), id: r.id }))
}
// A stale writer gets one separate, visible recovery copy. Following keystrokes
// from that writer follow the copy, even when IPC acknowledgements overlap.
function commit(store, { paper, kind, id, value, edit }) {
  check(paper, kind)
  if (
    !validKey(id) ||
    !value ||
    value.id !== id ||
    !validKey(value.stamp) ||
    !validKey(edit.recovery) ||
    edit.recovery === id ||
    (kind === 'note' ? typeof value.html !== 'string' : !Array.isArray(value.messages))
  )
    throw Error('Invalid edit')
  return store.tx(() => {
    const prior = entries(store.db, paper, kind, id)
    const conflict = (prior?.stamp ?? null) !== edit.expected
    if (edit.adopt) {
      const owner = store.item(paper)
      if (kind !== 'note' || conflict || !owner || owner.deleted || prior?.deletedAt || prior?.archived)
        throw Error('The note changed. Review the draft again. / 便笺已变更，请重新核对草稿。')
      require('./connect/agent-drafts.cjs').consume(store.db, edit.adopt)
    }
    const key = conflict ? edit.recovery : id
    const old = conflict ? entries(store.db, paper, kind, key) : prior
    if (conflict && old && (old.conflictOf !== id || old.stamp !== edit.expected))
      throw Error('Conflict copy changed / 恢复副本已变更')
    const time = Date.now()
    const next = { ...value, id: key }
    delete next.owner
    delete next.ownerTitle
    if (!old && !conflict && !next.createdAt) next.createdAt = time
    if (old?.createdAt) next.createdAt = old.createdAt
    if (conflict) {
      next.conflictOf = id
      next.deletedAt = null
      next.archived = false
      delete next.threadId
    }
    // Typing a title before the first sentence must not spend the first
    // recovery point on an empty body. Explicit replacements bypass the timer.
    if (
      kind === 'note' &&
      old &&
      (old.html || (edit.snapshot && old.title)) &&
      (old.html !== value.html || old.title !== value.title)
    ) {
      if (edit.snapshot || !old.snapshotAt || time - old.snapshotAt >= 30000) {
        const revision = randomUUID()
        store.save(paper, 'revision', revision, {
          id: revision,
          time,
          noteId: key,
          title: old.title,
          html: old.html,
        })
        next.snapshotAt = time
      } else next.snapshotAt = old.snapshotAt
    } else if (old?.snapshotAt) next.snapshotAt = old.snapshotAt
    if (kind === 'chat') composer().settle(store, paper, key)
    store.save(paper, kind, key, next)
    return { id: key, conflict }
  })
}
module.exports = { entries, opening, revisions, commit, replacements }

// Read across papers only on request, on the search worker. A result contains
// neither a conversation thread id nor a draft, rich text body or image payload.
function history(db, { kind, paper, q = '', scope, includeHome = false }) {
  check(paper, kind)
  const { entryText, snippet, text, resumeKind, latestPreview } = require('./entry-text.cjs')
  const here = db.prepare('SELECT metadata FROM papers WHERE id=?').get(paper)
  const folder = here && JSON.parse(here.metadata).folder
  if (!['paper', 'project', 'library'].includes(scope)) throw Error('Invalid history scope')
  const onlyHere = (scope === 'paper' && kind === 'chat') || (scope === 'project' && !folder)
  if (onlyHere && !includeHome) return []
  const where = ['r.kind=?', 'p.deleted=0']
  const params = [kind]
  if (onlyHere || !includeHome) {
    where.push(onlyHere ? 'r.paper=?' : 'r.paper<>?')
    params.push(paper)
  }
  if (scope === 'project' && folder) {
    where.push("json_extract(p.metadata,'$.folder')=?")
    params.push(folder)
  }
  // Only a remote note with linkedPapers can belong to this paper.
  // Resolve actual members in JS as before, including escaped identities.
  if (scope === 'paper' && kind === 'note') {
    // Match the linked_note partial index. Let the decoder report corrupt rows.
    const shared =
      "CASE WHEN json_valid(r.value) THEN json_type(r.value,'$.linkedPapers') IS NOT NULL ELSE 1 END"
    where.push(includeHome ? `(r.paper=? OR ${shared})` : shared)
    if (includeHome) params.push(paper)
  }
  const query = db.prepare(`SELECT r.rowid,r.*,p.title as ownerTitle FROM records r
    JOIN papers p ON p.id=r.paper WHERE ${where.join(' AND ')}`)
  const result = []
  const replaced = replacements(db)
  const term = q.toLocaleLowerCase()
  for (const r of query.iterate(...params)) {
    const row = decode(db, r)
    if (kind === 'chat' && replaced(row)) continue
    const linked = Array.isArray(row.linkedPapers) && row.linkedPapers.includes(paper)
    const home = row.owner === paper
    if (scope === 'paper' && !home && !linked) continue
    const body =
      kind === 'chat' && !term ? '' : entryText(kind === 'chat' && !home ? { ...row, draft: '' } : row)
    if (
      term &&
      ![row.title, r.ownerTitle, row.topic, body].some((x) => text(x).toLocaleLowerCase().includes(term))
    )
      continue
    const { id, owner, deletedAt, createdAt, updatedAt, archived, pinned, favorite } = row
    result.push({
      id,
      owner,
      deletedAt,
      createdAt,
      updatedAt,
      archived,
      pinned,
      favorite,
      linked,
      ownerTitle: r.ownerTitle,
      title: text(row.title),
      topic: text(row.topic),
      preview: kind === 'chat' && !term ? latestPreview(row, home) : snippet(body, q),
      ...(kind === 'chat' && { resume: resumeKind(row) }),
      ...(row.branch && { branch: true }),
      ...(row.conflictOf && { conflictOf: true }),
      remote: true,
    })
  }
  return result
}
module.exports.history = history
