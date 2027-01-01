'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { Store } = require('../desktop/store.cjs')
const { prepare, fill, query } = require('../desktop/passages.cjs')
function store(t) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'pv-groups-'))
  const db = new Store(dir)
  t.after(() => {
    db.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  return db
}
const sample = fs.readFileSync(join(__dirname, '../sample/The-Reading-Gap.pdf'))
const page = (num, body = 'Section ' + num) => ({ num, body, blocks: [{ text: body }] })
test('Restore keeps local and first imported folder identities and validates even repeated rows', (t) => {
  const old = store(t),
    dest = store(t)
  const ids = ['__proto__', 'constructor', 'A', 'a', 'e\u0301', 'é']
  const incoming = ids.map((id) => ({ id, name: 'First ' + id }))
  const local = [{ id: 'A', name: 'Mine' }]
  old.set('folders', [...incoming, ...ids.map((id) => ({ id, name: 'Later ' + id }))])
  const doc = old.importPDF(sample, 'sample.pdf', { folder: 'A' })
  dest.set('folders', local)
  const pack = old.backup()
  const bad = structuredClone(pack)
  const row = bad.rows.settings.find((x) => x.key === 'folders')
  row.value = JSON.stringify([...JSON.parse(row.value), { id: 'A', name: false }])
  assert.throws(() => dest.restore(bad))
  assert.deepEqual(dest.get('folders'), local)
  assert.equal(dest.item(doc.id), undefined)
  assert(!fs.existsSync(dest.file(doc.id)))
  assert.equal(dest.restore(pack), 1)
  assert.equal(dest.restore(pack), 0)
  assert.deepEqual(dest.get('folders'), [...local, ...incoming.filter((r) => r.id !== 'A')])
})

test('Removing a folder preserves edit fields, deleted papers and transaction rollback', (t) => {
  const db = store(t)
  db.set('folders', [
    { id: 'one', name: 'A' },
    { id: 'two', name: 'B' },
  ])
  const a = db.importPDF(sample, 'a.pdf', { manual: true, folder: 'one', page: 3 })
  const b = db.importPDF(Buffer.from('%PDF-other'), 'b.pdf', { folder: 'one' })
  db.organize([b.id], 'trash')
  const before = db.list()
  db.db.exec(
    "CREATE TRIGGER fail BEFORE UPDATE ON papers WHEN new.id='" +
      a.id +
      "' BEGIN SELECT RAISE(ABORT,'full'); END",
  )
  assert.throws(() => db.removeFolder('one'), /full/)
  assert.deepEqual(db.list(), before)
  db.db.exec('DROP TRIGGER fail')
  db.removeFolder('one')
  assert.deepEqual(db.item(a.id).metadata, { ...a.metadata, folder: null })
  assert(db.item(b.id).deleted)
  assert.equal(db.item(b.id).metadata.folder, null)
  assert.deepEqual(db.get('folders'), [{ id: 'two', name: 'B' }])
})

test('Grouped and oversized page writes preserve sequence, OCR visibility and FTS invalidation', (t) => {
  const s = store(t),
    { id } = s.importPDF(sample, 'a.pdf')
  for (let i = 0; i < 4; i++)
    s.indexBatch(
      id,
      Array.from({ length: 128 }, (_, j) => page(i * 128 + j + 1)),
      true,
    )
  assert(prepare(s.db))
  while (fill(s.db)) {}
  const edits = Array.from({ length: 37 }, (_, j) => page(j + 1, 'update ' + j))
  edits[0] = page(2, 'first')
  edits[1] = page(2, 'second')
  edits[12] = page(13, 'Title ' + '文'.repeat(140000))
  edits[13] = { ...page(14, 'last'), ocrAlternate: { body: 'previous', blocks: [] } }
  s.indexBatch(id, edits, true)
  assert.equal(s.pages(id)[1].body, 'Section 2')
  s.indexBatch(id, edits)
  const all = s.pages(id)
  assert.equal(all.length, 512)
  assert.equal(all[1].body, 'second')
  assert.equal(all[12].body, edits[12].body)
  assert.equal(all[13].body, 'last')
  assert(!('ocrAlternate' in all[13]))
  assert.equal(query(s.db, { q: 'second' }, true)[0].page, 2)
  while (fill(s.db)) {}
  assert.deepEqual(query(s.db, { q: 'update' }, true), query(s.db, { q: 'update' }, false))
})
test('Validation and SQL failures in later pages roll back earlier groups and permit clean retries', (t) => {
  const s = store(t),
    { id } = s.importPDF(sample, 'a.pdf')
  const rows = Array.from({ length: 27 }, (_, i) => page(i + 1))
  assert.throws(() => s.indexBatch(id, [...rows, page(0)]))
  assert.deepEqual(s.pages(id), [])
  s.db.exec(
    "CREATE TRIGGER fail BEFORE INSERT ON pages WHEN new.num=20 BEGIN SELECT RAISE(ABORT,'full'); END",
  )
  assert.throws(() => s.indexBatch(id, rows), /full/)
  assert.deepEqual(s.pages(id), [])
  s.db.exec('DROP TRIGGER fail')
  s.indexBatch(id, rows)
  assert.deepEqual(s.pages(id), rows)
})
