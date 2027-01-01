'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { join } = require('node:path')
const { Store } = require('../desktop/store.cjs')
const { history, opening } = require('../desktop/entries.cjs')
const { prepare, fill, query } = require('../desktop/passages.cjs')
const { revisit } = require('../desktop/revisit.cjs')
const sample = fs.readFileSync(join(__dirname, '../sample/The-Reading-Gap.pdf'))
function fixture(t) {
  const home = fs.mkdtempSync(join(require('node:os').tmpdir(), 'pv-verify-'))
  const s = new Store(home)
  t.after(() => {
    if (s.db.isOpen) s.close()
    fs.rmSync(home, { recursive: true, force: true })
  })
  return { s }
}

test('Adaptive backfill yields after 16 on first request and bounds later large CJK batches', (t) => {
  const { s } = fixture(t)
  const { id } = s.importPDF(sample, 'p.pdf')
  const page = (num, body) => ({ num, body, blocks: [{ text: body }] })
  for (let i = 0; i < 5; i++)
    s.indexBatch(
      id,
      Array.from({ length: 100 }, (_, j) => page(i * 100 + j + 1, 'reading 生态测试')),
    )
  assert(prepare(s.db))
  assert.equal(fill(s.db), 16)
  assert(fill(s.db) > 16)
  while (fill(s.db)) {}
  s.indexBatch(
    id,
    Array.from({ length: 72 }, (_, i) => page(i + 1, '测量'.repeat(1300))),
  )
  assert.equal(fill(s.db), 16)
  assert.equal(fill(s.db), 16)
  for (const q of ['生态', '测量', 'reading'])
    assert.deepEqual(query(s.db, { q }, true), query(s.db, { q }, false))
})

test('Existing records, malformed rows and escaped associations survive index migration and re-editing', (t) => {
  const { s } = fixture(t)
  const a = s.importPDF(sample, 'a.pdf').id
  const b = s.importPDF(Buffer.from('%PDF-external'), 'b.pdf').id
  s.db.exec('DROP INDEX linked_note; DROP INDEX record_window')
  for (let i = 0; i < 47; i++)
    s.save(a, 'note', 'n' + i, { html: '<p>body</p>', title: String(i), updatedAt: 8 })
  const escaped = JSON.stringify({ html: 'shared', linkedPapers: [b] }).replace('linked', 'link\\u0065d')
  s.db.prepare("INSERT INTO records VALUES(?,'note','share',?,1)").run(a, escaped)
  const before = revisit(s.db, { paper: a })
  const head = opening(s.db, a, 'note', 'n0', () => null)
  s.close()
  const other = new Store(s.root)
  try {
    const linked = () => history(other.db, { paper: b, kind: 'note', scope: 'paper' })
    assert.deepEqual(
      linked().map((x) => x.id),
      ['share'],
    )
    assert.deepEqual(revisit(other.db, { paper: a }), before)
    assert.deepEqual(
      opening(other.db, a, 'note', 'n0', () => null),
      head,
    )
    other.save(a, 'note', 'share', { html: 'changed' })
    assert.deepEqual(linked(), [])
    other.db.prepare("INSERT INTO records VALUES(?,'note','bad','{',1)").run(a)
    assert.throws(linked)
  } finally {
    other.close()
  }
})

test('A new schema is rejected before index installation and no unchanged schema is rewritten', (t) => {
  const { s } = fixture(t)
  const version = () => s.db.prepare('PRAGMA data_version').get().data_version
  const initial = version()
  const current = new Store(s.root)
  current.close()
  assert.equal(version(), initial)
  s.db.exec('DROP INDEX linked_note; PRAGMA user_version=2')
  assert.throws(() => new Store(s.root), /Newer library/)
  assert.equal(s.db.prepare("SELECT 1 FROM sqlite_schema WHERE name='linked_note'").get(), undefined)
  assert.equal(s.db.prepare('PRAGMA user_version').get().user_version, 2)
})

test('Queued duplicates still verify the on-disk PDF and preserve metadata and prior reading progress', async (t) => {
  const { s } = fixture(t)
  const { id } = s.importPDF(sample, 'sample.pdf')
  s.patch(id, { title: 'Edited', metadata: { manual: true, page: 3 } })
  fs.writeFileSync(s.file(id), '%PDF-corrupt')
  const duplicate = await s.importQueued(sample, 'other.pdf')
  assert(duplicate.duplicate)
  assert.equal(duplicate.title, 'Edited')
  assert.equal(duplicate.metadata.page, 3)
  assert.deepEqual(s.read(id), sample)
})

test('JSON encoding keeps the original wire format for escaped strings and mixed-script content', (t) => {
  const { s } = fixture(t)
  const { id } = s.importPDF(sample, 'sample.pdf')
  const text = '引文\n"αβ" \\ & <p>🚀</p>'
  s.patch(id, { title: text })
  s.save(id, 'note', 'a', { html: text })
  s.index(id, 1, { body: text, blocks: [{ text }] })
  assert.equal(s.jsonBackup(), JSON.stringify(s.backup()))
  const invalid = s.backup()
  invalid.rows.records[0].value = '{'
  const dir = fs.mkdtempSync(join(require('node:os').tmpdir(), 'pv-restore-'))
  const target = new Store(dir)
  try {
    assert.throws(() => target.restore(invalid))
    assert.equal(target.item(id), undefined)
    assert(!fs.existsSync(target.file(id)))
  } finally {
    target.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
