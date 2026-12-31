const test = require('node:test')
const assert = require('node:assert/strict')
const { DatabaseSync } = require('node:sqlite')
const { findNotes } = require('../desktop/desk-notes.cjs')
function start(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec(
    'CREATE TABLE papers(id,title,metadata,deleted); CREATE TABLE records(paper,kind,id,value,updated)',
  )
  const owner = 'a'.repeat(64)
  const add = db.prepare('INSERT INTO papers VALUES (?,?,?,?)')
  add.run(owner, 'Project A', '{}', 0)
  add.run('b'.repeat(64), 'Archived paper', '{}', 1)
  const save = (id, html, kind = 'note', paper = owner) =>
    db
      .prepare('INSERT INTO records VALUES(?,?,?,?,1)')
      .run(paper, kind, id, JSON.stringify({ html, threadId: 'secret' }))
  return { db, owner, save }
}
test('paging through equally recent notes preserves SQL order and separates text from attributes', (t) => {
  const { db, save } = start(t)
  for (let n = 0; n < 63; n++) save('n' + n, '<b>Fi</b>gure&nbsp;45 &amp; 46')
  save('bad', '<img alt="Figure 45 &amp; 46"><a href="private">Link</a>')
  save('other', 'Figure 45 & 46', 'chat')
  save('gone', 'Figure 45 & 46', 'note', 'b'.repeat(64))
  const pages = [0, 30, 60].map((offset) => findNotes(db, { q: 'FIGURE  45 & 46', offset, loose: true }))
  assert.deepEqual(
    pages.map((p) => p.count),
    [63, 63, 63],
  )
  assert.deepEqual(
    pages.flatMap((p) => p.items.map((n) => n.id)),
    Array.from({ length: 63 }, (_, i) => 'n' + (62 - i)),
  )
  assert(!JSON.stringify(pages).includes('secret'))
  assert.equal(findNotes(db, { q: 'private' }).count, 0)
})
test('moving a result to a different collection invalidates a pending unfiled destination', (t) => {
  const { db, save, owner } = start(t)
  save('which', 'Does it transfer?')
  const q = 'transfer'
  const [entry] = findNotes(db, { q, loose: true }).items
  db.prepare('UPDATE papers SET metadata=? WHERE id=?').run('{"folder":"C"}', owner)
  assert.equal(findNotes(db, { q, entry, loose: true }), null)
  assert.equal(findNotes(db, { q, entry, folder: 'C' }).id, 'which')
  assert.equal(findNotes(db, { q, entry: { ...entry, owner: 'b'.repeat(64) } }), null)
})
