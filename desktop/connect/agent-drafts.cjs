'use strict'
const { randomUUID } = require('node:crypto')
const { source, normalize, digest } = require('./agent-share.cjs')

// The existing history records participate in library backups and are
// deleted with their owning paper. Store positions and fingerprints only,
// never a copy of the grant, request key or private neighboring text.
const prefix = require('../record-id.cjs').evidence
const invalid = '草稿或来源无效，请核对已分享的引文 · Check the draft and shared quotation.'
function atomic(db, work) {
  db.exec('SAVEPOINT agent_draft')
  try {
    const result = work()
    db.exec('RELEASE agent_draft')
    return result
  } catch (e) {
    db.exec('ROLLBACK TO agent_draft; RELEASE agent_draft')
    throw e
  }
}
function reference(db, { paper, page, text }, grant) {
  if (page === undefined && text === undefined) return
  if (
    !grant ||
    grant.paper !== paper ||
    grant.page !== page ||
    typeof text !== 'string' ||
    !text.isWellFormed() ||
    text.length > 4000
  )
    throw Error(invalid)
  const quote = normalize(text)
  if (quote.length < 3 || !grant.quote.includes(quote)) throw Error(invalid)
  const row = source(db, paper, page)
  if (!row || digest(row.body) !== grant.hash) throw Error(invalid)
  const start = row.body.indexOf(grant.quote) + grant.quote.indexOf(quote)
  return JSON.stringify({ page, start, length: quote.length, hash: grant.hash, quote: digest(quote) })
}
function propose(db, data, grant) {
  const { paper, body, requestId } = data
  if (
    typeof body !== 'string' ||
    !body.trim() ||
    body.includes('\0') ||
    !body.isWellFormed() ||
    body.length > 20000 ||
    (requestId !== undefined &&
      (typeof requestId !== 'string' || !/^[A-Za-z0-9._:-]{1,96}$/.test(requestId)))
  )
    throw Error(invalid)
  const value = reference(db, data, grant)
  const id = requestId ? digest(JSON.stringify([prefix, paper, requestId])) : randomUUID()
  return atomic(db, () => {
    const existing = db
      .prepare(
        "SELECT d.body,h.value FROM drafts AS d LEFT JOIN records AS h ON h.paper=d.paper AND h.kind='history' AND h.id=? WHERE d.paper=? AND d.id=?",
      )
      .get(prefix + id, paper, id)
    if (existing) {
      if (existing.body !== body || (existing.value ?? undefined) !== value) throw Error(invalid)
      return { draft: id, status: 'pending', duplicate: true }
    }
    const now = Date.now()
    db.prepare('INSERT INTO drafts(id,paper,body,created) VALUES(?,?,?,?)').run(id, paper, body, now)
    if (value)
      db.prepare("INSERT INTO records(paper,kind,id,value,updated) VALUES(?,'history',?,?,?)").run(
        paper,
        prefix + id,
        value,
        now,
      )
    return { draft: id, status: 'pending' }
  })
}
function resolve(db, paper, encoded) {
  try {
    const { page, start, length, hash, quote } = JSON.parse(encoded)
    if (
      !Number.isSafeInteger(start) ||
      start < 0 ||
      !Number.isSafeInteger(length) ||
      length < 3 ||
      length > 4000
    )
      return
    const row = source(db, paper, page)
    if (!row || digest(row.body) !== hash) return
    const text = row.body.slice(start, start + length)
    if (text.length === length && digest(text) === quote) return { page, text }
  } catch {}
}
function listDrafts(db, paper) {
  const rows = db
    .prepare(
      `SELECT d.*,h.value FROM drafts AS d
   JOIN papers a ON a.id=d.paper AND a.deleted=0
   LEFT JOIN records h ON h.paper=d.paper AND h.kind='history' AND h.id=(?||d.id)
   WHERE d.paper=? ORDER BY d.created DESC,d.rowid DESC`,
    )
    .all(prefix, paper)
  return rows.map(({ value, ...r }) => {
    if (value == null) return r
    const ref = resolve(db, paper, value)
    return ref ? { ...r, source: ref } : { ...r, stale: true }
  })
}
function dismissDraft(db, paper, id) {
  return atomic(db, () => {
    const removed = db.prepare('DELETE FROM drafts WHERE id=? AND paper=?').run(id, paper)
    if (removed.changes)
      db.prepare("DELETE FROM records WHERE kind='history' AND paper=? AND id=?").run(paper, prefix + id)
    return Boolean(removed.changes)
  })
}
// A reviewed draft and the editor snapshot must be consumed together.
// Re-read the exact proposal and its original evidence under the write lock.
function consume(db, expected) {
  if (
    !db.isTransaction ||
    !require('../record-id.cjs')(expected.id) ||
    typeof expected.paper !== 'string' ||
    !/^[a-f0-9]{64}$/.test(expected.paper)
  )
    throw Error(invalid)
  const live = listDrafts(db, expected.paper).find((d) => d.id === expected.id)
  if (
    !live ||
    live.created !== expected.created ||
    live.body !== expected.body ||
    live.stale !== expected.stale ||
    live.source?.page !== expected.source?.page ||
    live.source?.text !== expected.source?.text ||
    !dismissDraft(db, expected.paper, expected.id)
  )
    throw Error('Draft or source changed. Review it again. / 草稿或来源已变更，请重新核对。')
}
module.exports = { propose, listDrafts, dismissDraft, consume, prefix }
