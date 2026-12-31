const test = require('node:test')
const assert = require('node:assert/strict')
const { DatabaseSync } = require('node:sqlite')
const { Store } = require('../desktop/store.cjs')
const path = require('node:path'),
  fs = require('node:fs'),
  os = require('node:os')
function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-biblio-'))
  const s = new Store(dir)
  const ids = []
  const insert = s.db.prepare('INSERT INTO papers VALUES(?,?,?,?,?,?,?)')
  s.tx(() => {
    for (let i = 0; i < 220; i++) {
      const id = i.toString(16).padStart(64, '0')
      ids.push(id)
      insert.run(
        id,
        i === 0 ? 'ΓΙΑ ΤΟΝ ΚΌΣΜΟ' : 'Étude ' + i,
        i % 11 === 0 ? '李思' : 'Dvořák',
        i % 17 === 0 ? '声学' : 'Paper',
        i % 6 === 0 ? 1 : 0,
        JSON.stringify({ folder: i % 9 }),
        i % 4,
      )
    }
  })
  t.after(() => {
    s.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  return { s, ids, dir }
}
test('desktop filtering preserves exact Unicode matching, stable ties, trash, and overlapping text hits', (t) => {
  const { s, ids } = setup(t)
  for (const [q, known] of [
    ['ΤΟΝ ΚΌΣΜΟ', []],
    ['声学', [ids[0], ids[1]]],
    ['11 李思', [ids[11]]],
    ['dvořák paper', ids.slice(0, 120)],
    ['ÉTUDE 102', [ids[74]]],
    ['é', []],
    ['none', ids],
  ]) {
    const expected = s
      .list()
      .papers.filter(
        (r) =>
          known.includes(r.id) ||
          [r.title, r.author, r.subtitle].join(' ').toLocaleLowerCase().includes(q.toLocaleLowerCase()),
      )
    assert.deepEqual(s.list(q, known).papers, expected)
  }
})
test('a projected query sees changes from a second writer, rollback, deleted notes and full page fallback', (t) => {
  const { s, ids, dir } = setup(t)
  const q = 'restored title'
  assert.equal(s.list(q, []).papers.length, 0)
  const other = new DatabaseSync(path.join(dir, 'library.sqlite'))
  try {
    other.prepare('UPDATE papers SET title=?,metadata=? WHERE id=?').run(q, '{"folder":"remote"}', ids[12])
  } finally {
    other.close()
  }
  assert.equal(s.list(q, []).papers[0].metadata.folder, 'remote')
  assert.throws(
    () =>
      s.tx(() => {
        s.patch(ids[12], { title: 'temporary' })
        assert.equal(s.list(q, []).papers.length, 0)
        throw Error('rollback')
      }),
    /rollback/,
  )
  s.index(ids[20], 1, { body: q, blocks: [] })
  s.save(ids[18], 'note', 'note', { html: q, deletedAt: 123 })
  assert.deepEqual(
    s
      .list(q)
      .papers.map((p) => p.id)
      .sort(),
    [ids[12], ids[20]],
  )
})
