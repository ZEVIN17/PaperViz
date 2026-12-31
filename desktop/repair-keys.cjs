'use strict'
// 1.x web imports could store a NUL in a SQLite TEXT primary key. Reading
// that key as JS text can alias another record. Read the bytes, never match
// an old key by its visible prefix, and never rewrite arbitrary prose.
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { DatabaseSync } = require('node:sqlite')
const valid = require('./record-id.cjs')
const { composer, evidence } = valid

function candidates(db, table) {
  // Scan only the covering key index. Normal keys never cross into JS.
  const list = db
    .prepare(
      `SELECT rowid,hex(id) AS raw FROM ${table}
    WHERE id IS NULL OR id='' OR instr(id,char(0))>0 OR length(CAST(id AS BLOB))>512`,
    )
    .all()
  const read = db.prepare(
    'SELECT paper' + (table === 'records' ? ',kind' : '') + ' FROM ' + table + ' WHERE rowid=?',
  )
  return list.flatMap(({ rowid, raw }) => {
    const id = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.from(raw, 'hex'))
    const { paper, kind = 'draft' } = read.get(rowid)
    if (valid.record(kind, id)) return []
    return [{ table, rowid, paper, kind, id, key: randomUUID() }]
  })
}
function snapshot(db, root) {
  const name = 'before-key-repair-' + randomUUID() + '.sqlite'
  const file = path.join(root, name)
  fs.closeSync(fs.openSync(file, 'wx', 0o600))
  try {
    db.prepare('VACUUM INTO ?').run(file)
    const copy = new DatabaseSync(file, { readOnly: true })
    try {
      if (copy.prepare('PRAGMA quick_check(1)').get()?.quick_check !== 'ok') throw Error('Invalid copy')
    } finally {
      copy.close()
    }
    const fd = fs.openSync(file, 'r+')
    try {
      fs.fsyncSync(fd)
    } finally {
      fs.closeSync(fd)
    }
  } catch (e) {
    fs.rmSync(file, { force: true })
    throw Error(
      'Could not verify the migration backup. Check free space. / 无法校验升级备份，请检查剩余空间。',
      { cause: e },
    )
  }
  return name
}

function repair(store) {
  const { db } = store
  const version = () => db.prepare('PRAGMA data_version').get().data_version
  const before = version()
  const rows = candidates(db, 'records').concat(candidates(db, 'drafts'))
  if (!rows.length) return
  const name = snapshot(db, store.root)
  const byOwner = new Map()
  const map = (paper, kind, id) => byOwner.get(paper)?.get(kind)?.get(id)
  for (const row of rows) {
    if (!byOwner.has(row.paper)) byOwner.set(row.paper, new Map())
    const groups = byOwner.get(row.paper)
    if (!groups.has(row.kind)) groups.set(row.kind, new Map())
    const ids = groups.get(row.kind)
    if (ids.has(row.id)) throw Error('Ambiguous library keys / 无法区分书库编号')
    ids.set(row.id, row.key)
  }
  store.tx(() => {
    if (version() !== before) throw Error('Library changed during upgrade / 升级时书库被修改，请重新打开')
    for (const row of rows) {
      let key = row.key
      if (row.kind === 'history') {
        for (const [prefix, kind] of [
          [composer, 'chat'],
          [evidence, 'draft'],
        ]) {
          if (row.id.startsWith(prefix)) {
            const attached = map(row.paper, kind, row.id.slice(prefix.length))
            if (attached) key = prefix + attached
            else if (prefix === composer) throw Error('Unresolved pending draft / 未能定位输入草稿')
          }
        }
      }
      const result = db.prepare('UPDATE ' + row.table + ' SET id=? WHERE rowid=?').run(key, row.rowid)
      if (result.changes !== 1) throw Error('Key repair interrupted / 编号修复中断')
    }
    const setValue = db.prepare('UPDATE records SET value=? WHERE rowid=?')
    const relevant = db.prepare(
      "SELECT rowid,id,kind,value FROM records WHERE paper=? AND kind IN ('note','chat','revision')",
    )
    for (const paper of byOwner.keys()) {
      for (const { rowid, id, kind, value } of relevant.iterate(paper)) {
        const entry = JSON.parse(value)
        if (!entry || typeof entry !== 'object') continue
        let changed = false
        function rewrite(obj, field, type, self = false) {
          if (typeof obj?.[field] !== 'string') return
          const next = map(paper, type, obj[field])
          if (next && (!self || next === id)) {
            obj[field] = next
            changed = true
          }
        }
        rewrite(entry, 'id', kind, true)
        if (kind === 'revision') rewrite(entry, 'noteId', 'note')
        else rewrite(entry, 'conflictOf', kind)
        if (kind === 'chat') rewrite(entry.branch, 'parent', 'chat')
        if (changed) setValue.run(JSON.stringify(entry), rowid)
      }
    }
    const setMeta = db.prepare('UPDATE papers SET metadata=? WHERE id=?')
    for (const { id, metadata } of db.prepare('SELECT id,metadata FROM papers').iterate()) {
      const m = JSON.parse(metadata)
      const note = map(m.noteOwner || id, 'note', m.note)
      const chat = map(id, 'chat', m.chat)
      if (note || chat)
        setMeta.run(JSON.stringify({ ...m, ...(note && { note }), ...(chat && { chat }) }), id)
    }
  })
  return { count: rows.length, name }
}
module.exports = repair
