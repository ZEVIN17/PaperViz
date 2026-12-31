'use strict'
// Permanent removal is the only operation that can cascade into notes
// still in use by other papers. Review only the affected records. The
// renderer never gets their HTML or authority to choose an unrelated owner.
const { createHash, randomUUID } = require('node:crypto')
const changed = () => Error('Linked notes changed. Review again. / 关联便笺已变动，请重新核对。')
const isId = (s) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s)
const text = (s) => (typeof s === 'string' ? s : '')
function plan(db, ids) {
  const selected = new Set(ids)
  if (!selected.size) throw Error('Select a paper first')
  const hash = createHash('sha256')
  const item = db.prepare('SELECT id,title,deleted FROM papers WHERE id=?')
  const notes = db.prepare(`SELECT id,value FROM records WHERE paper=? AND kind='note'
    AND json_type(value,'$.linkedPapers')='array' ORDER BY id`)
  const moves = []
  const known = new Map()
  function paper(id) {
    if (!known.has(id)) known.set(id, item.get(id))
    return known.get(id)
  }
  for (const id of [...selected].sort()) {
    const p = isId(id) && paper(id)
    if (!p?.deleted) throw Error('Move to Trash first / 需先放入回收站')
    hash.update(JSON.stringify(p))
    for (const r of notes.iterate(id)) {
      const n = JSON.parse(r.value)
      const eligible = [...new Set(n.linkedPapers)].filter((k) => isId(k) && !selected.has(k) && paper(k))
      if (!eligible.length) continue
      const target = eligible.find((k) => !paper(k).deleted) || eligible[0]
      const to = paper(target)
      hash.update(JSON.stringify([r.id, to])).update(r.value)
      moves.push({
        from: id,
        id: r.id,
        to: target,
        title: text(n.title).slice(0, 140).toWellFormed(),
        destination: text(to.title).slice(0, 140).toWellFormed(),
        trashed: !!to.deleted,
        archived: !!n.archived,
        deleted: !!n.deletedAt,
      })
    }
  }
  return { moves, token: hash.digest('hex') }
}
function review(db, ids) {
  const { moves, token } = plan(db, ids)
  return { token, count: moves.length, items: moves.slice(0, 100) }
}
function apply(store, ids, choice) {
  const { db } = store
  if (!db.isTransaction) throw Error('Removal requires a transaction')
  const { moves, token } = plan(db, ids)
  if ((moves.length || choice) && (token !== choice?.token || !['move', 'delete'].includes(choice?.action)))
    throw changed()
  const destinations = new Set()
  const remapped = new Map()
  if (choice?.action === 'move' && moves.length) {
    const get = db.prepare("SELECT value FROM records WHERE paper=? AND kind='note' AND id=?")
    const exists = db.prepare('SELECT 1 FROM records WHERE paper=? AND kind=? AND id=?')
    const oldRevisions = db.prepare(
      "SELECT id,value,updated FROM records WHERE paper=? AND kind='revision' ORDER BY id",
    )
    const insert = db.prepare('INSERT INTO records(paper,kind,id,value,updated) VALUES (?,?,?,?,?)')
    const fromPapers = new Set()
    for (const move of moves) {
      const { from, id, to } = move
      const note = JSON.parse(get.get(from, id).value)
      const key = exists.get(to, 'note', id) ? randomUUID() : id
      // The new key belongs to the destination; a writer with the old
      // revision cannot overwrite it. A collision never replaces a note.
      note.id = key
      note.stamp = randomUUID()
      delete note.owner
      delete note.ownerTitle
      delete note.conflictOf
      note.linkedPapers = [...new Set(note.linkedPapers)].filter((k) => isId(k) && !ids.has(k) && k !== to)
      store.save(to, 'note', key, note)
      remapped.set(from + '/' + id, { owner: to, id: key, linked: note.linkedPapers })
      fromPapers.add(from)
      destinations.add(to)
    }
    // Scan the old owner's history once. Never load every screenshot revision
    // into memory. A primary key collision also remaps the revision key.
    for (const source of fromPapers) {
      for (const row of oldRevisions.iterate(source)) {
        const rev = JSON.parse(row.value)
        const dest = remapped.get(source + '/' + rev?.noteId)
        if (!dest) continue
        const key = exists.get(dest.owner, 'revision', row.id) ? randomUUID() : row.id
        insert.run(
          dest.owner,
          'revision',
          key,
          JSON.stringify({ ...rev, id: key, noteId: dest.id }),
          row.updated,
        )
      }
    }
  }
  const remembered = db
    .prepare("SELECT id,metadata FROM papers WHERE json_type(metadata,'$.noteOwner')='text'")
    .all()
  const update = db.prepare('UPDATE papers SET metadata=? WHERE id=?')
  for (const row of remembered) {
    if (ids.has(row.id)) continue
    const m = JSON.parse(row.metadata)
    if (!ids.has(m.noteOwner)) continue
    const dest = remapped.get(m.noteOwner + '/' + m.note)
    if (dest && (row.id === dest.owner || dest.linked.includes(row.id))) {
      m.noteOwner = dest.owner
      m.note = dest.id
    } else {
      delete m.noteOwner
      delete m.note
    }
    // Keep the actual reading time and desk order unchanged.
    update.run(JSON.stringify(m), row.id)
  }
  return { moved: remapped.size, destinations: [...destinations] }
}
module.exports = { review, apply }
