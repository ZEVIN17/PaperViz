'use strict'
// A session may contain many megabytes of turns and embedded images. Store its
// changing input and scroll position as a small, durable, compare-and-swap edit.
// No timers or renderer-only drafts. The original table and backup format stay
// readable by previous releases. Every full edit folds its pending changes.
const { randomUUID } = require('node:crypto')
const prefix = require('./record-id.cjs').composer
const pending = "kind='history' AND id GLOB '" + prefix + "*'"
const valid = require('./record-id.cjs')
const validPage = (n) => n === null || (Number.isSafeInteger(n) && n > 0)
const fields = (d) => ({
  ...(validPage(d.draftPage) ? { draftPage: d.draftPage } : {}),
  ...(typeof d.draft === 'string' ? { draft: d.draft } : {}),
  ...(d.scrollTop === null || Number.isFinite(d.scrollTop) ? { scrollTop: d.scrollTop } : {}),
  stamp: d.stamp,
  updatedAt: d.updatedAt,
})
function read(db, paper, id) {
  const record = db
    .prepare("SELECT value FROM records WHERE paper=? AND kind='history' AND id=?")
    .get(paper, prefix + id)
  return record && JSON.parse(record.value)
}
function remove(db, paper, id) {
  db.prepare("DELETE FROM records WHERE paper=? AND kind='history' AND id=?").run(paper, prefix + id)
}
function matches(d, row, raw) {
  return row && row.rowid === d.rowid && row.updated === d.time && raw?.stamp === d.base
}
function merge(db, r, raw) {
  if (r.kind !== 'chat') return raw
  const update = read(db, r.paper, r.id)
  if (!update || !matches(update, r, raw) || !valid(update.stamp)) return raw
  return { ...raw, ...fields(update) }
}
function change(store, { paper, id, edit, value }) {
  if (
    !/^[a-f0-9]{64}$/.test(paper) ||
    !valid(id) ||
    !valid(value?.stamp) ||
    !valid(edit?.expected) ||
    value.stamp === edit.expected ||
    !Number.isSafeInteger(value.updatedAt) ||
    Object.keys(value).some((k) => !['draft', 'draftPage', 'scrollTop', 'stamp', 'updatedAt'].includes(k)) ||
    ('draft' in value && typeof value.draft !== 'string') ||
    ('draftPage' in value && (!('draft' in value) || !validPage(value.draftPage))) ||
    ('scrollTop' in value && value.scrollTop !== null && !Number.isFinite(value.scrollTop))
  )
    throw Error('Invalid composer edit')
  return store.tx(() => {
    const db = store.db
    const base = db
      .prepare("SELECT rowid,updated FROM records WHERE paper=? AND kind='chat' AND id=?")
      .get(paper, id)
    const current = read(db, paper, id)
    if (!base) return { full: true }
    if (current) {
      if (current.rowid !== base.rowid || current.time !== base.updated || current.stamp !== edit.expected)
        return { full: true }
    } else {
      const first = db
        .prepare("SELECT json_extract(value,'$.stamp') as stamp FROM records WHERE rowid=?")
        .get(base.rowid)
      if (first.stamp !== edit.expected) return { full: true }
    }
    const update = {
      ...fields({ ...current, ...value }),
      base: current?.base ?? edit.expected,
      rowid: base.rowid,
      time: base.updated,
    }
    store.save(paper, 'history', prefix + id, update)
    return { id, conflict: false }
  })
}
// Closing a library or making a backup materializes ordinary 1.x chat rows.
// A killed process may leave edits here. On reopen never attach such a draft
// to an externally replaced conversation, even if the chat id was recycled.
function compact(store) {
  const db = store.db
  if (!db.prepare('SELECT 1 FROM records WHERE ' + pending + ' LIMIT 1').get()) return
  return store.tx(() => {
    const rows = db
      .prepare('SELECT paper,id,value FROM records WHERE ' + pending + ' ORDER BY updated,rowid')
      .all()
    for (const row of rows)
      settle(store, row.paper, row.id.slice(prefix.length), false, JSON.parse(row.value))
  })
}
// Called inside the same transaction as a full write. A downgraded client
// may replace a base row and even reuse its stamp before the next startup.
// Its session must never receive an older session's text or provider thread.
function settle(store, paper, id, writing = true, d = read(store.db, paper, id)) {
  if (!d) return
  if (!valid(d.base) || !valid(d.stamp) || !Number.isSafeInteger(d.updatedAt))
    throw Error('Invalid pending draft')
  const before = store.db
    .prepare("SELECT rowid,updated,value FROM records WHERE paper=? AND kind='chat' AND id=?")
    .get(paper, id)
  const original = before && JSON.parse(before.value)
  if (matches(d, before, original)) {
    if (!writing) store.save(paper, 'chat', id, { ...original, ...fields(d) })
  } else if (typeof d.draft === 'string' && d.draft) {
    const copy = randomUUID()
    store.save(paper, 'chat', copy, {
      id: copy,
      conflictOf: id,
      title: '',
      messages: [],
      draft: d.draft,
      ...(validPage(d.draftPage) ? { draftPage: d.draftPage } : {}),
      stamp: randomUUID(),
      createdAt: d.updatedAt,
      updatedAt: d.updatedAt,
      deletedAt: original ? original.deletedAt || null : Date.now(),
      archived: !!original?.archived,
    })
  }
  remove(store.db, paper, id)
}
module.exports = { change, merge, settle, compact, pending, prefix, read }
