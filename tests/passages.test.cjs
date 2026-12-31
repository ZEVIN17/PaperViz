const { test } = require('node:test')
const assert = require('node:assert/strict')
const { mkdtempSync, rmSync } = require('node:fs')
const path = require('node:path')
const { tmpdir } = require('node:os')
const { Store } = require('../desktop/store.cjs')
const { prepare, fill, query, service } = require('../desktop/passages.cjs')

test('Literal paper matches survive backfill, trash, replace, restore and purge', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'pv-passage-'))
  const s = new Store(root)
  t.after(() => {
    s.close()
    rmSync(root, { recursive: true, force: true })
  })
  const text = 'x%"%_ "a" out-of-sample αβγ 🌱生态测试 <img> tHEORY ab c'
  const p = s.importPDF(Buffer.from('%PDF-SYNTHETIC'), 'test.pdf')
  const page = (num, body = text) => ({ num, body, blocks: [{ text: 'p.' }, { text: body }] })
  for (let i = 0; i < 5; i++)
    s.indexBatch(
      p.id,
      Array.from({ length: 100 }, (_, j) => page(100 * i + j + 1)),
    )
  assert.equal(prepare(s.db), true)
  const hits = (q) => query(s.db, { q }, true)
  assert.equal(hits('生态测试').length, 41)
  assert.equal(fill(s.db), 16)
  while (fill(s.db)) {}
  for (const q of [
    'x%"%_',
    '"a"',
    'out-of-sample',
    'αβγ',
    '🌱生态',
    '生态',
    '测',
    '<img>',
    'theory',
    'ab c',
    '"a" out',
    '%',
    'no match',
    '" OR "',
  ]) {
    const rows = hits(q)
    assert.deepEqual(rows, query(s.db, { q }, false), q)
    if (rows.length) assert.equal(rows[0].block, 1)
  }
  assert.equal(hits('theory')[0].match, 'tHEORY')
  s.index(p.id, 2, page(2, 'other'))
  assert.equal(hits('other')[0].page, 2)
  assert.equal(hits('theory')[1].page, 3)
  assert.equal(fill(s.db), 1)
  assert.equal(hits('other')[0].page, 2)
  s.patch(p.id, { deleted: 1 })
  assert.equal(hits('other').length, 0)
  s.patch(p.id, { deleted: 0 })
  s.save(p.id, 'note', 'n', { html: 'unique' })
  const job = service(root)
  try {
    assert.deepEqual(await job.search({ q: 'unique', mode: 'papers' }), [p.id])
    assert.equal((await job.search({ q: 'other' }))[0].page, 2)
  } finally {
    await job.close()
  }
  s.patch(p.id, { deleted: 1 })
  const archive = s.backup()
  s.purge(p.id)
  assert.equal(s.db.prepare('SELECT count(*) n FROM pv_map').get().n, 0)
  s.restore(archive)
  s.patch(p.id, { deleted: 0 })
  assert.equal(hits('other').length, 1)
})
