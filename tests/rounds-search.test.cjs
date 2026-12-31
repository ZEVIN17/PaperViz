'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { mkdtempSync, rmSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { Store } = require('../desktop/store.cjs')
const { prepare, query, fill, service } = require('../desktop/passages.cjs')
const { findNotes } = require('../desktop/desk-notes.cjs')
const { locator, fold } = require('../desktop/excerpt.cjs')

function library(t) {
  const root = mkdtempSync(join(tmpdir(), 'pv-search-runs-'))
  const store = new Store(root)
  t.after(() => {
    store.close()
    rmSync(root, { recursive: true, force: true })
  })
  return store
}
test('Short and rare passage plans preserve all sources, ties and offsets during and after backfill', (t) => {
  const store = library(t)
  const { db } = store
  const add = db.prepare('INSERT INTO papers VALUES(?,?,?,?,?,?,?)')
  const page = db.prepare('INSERT INTO pages VALUES(?,?,?,?)')
  store.tx(() => {
    for (let i = 0; i < 18; i++) {
      const id = i.toString(16).padStart(64, '0')
      add.run(id, 'Paper', 'A', 'Volume ' + i, i === 3 ? 1 : 0, '{}', i % 3)
      for (let j = 1; j <= 32; j++) {
        const text = 'AI 测试。文中 Test(s) K K. ' + (j * i === 40 ? 'Rare id!' : '')
        page.run(id, j, text, JSON.stringify({ blocks: [{ text }] }))
      }
    }
  })
  function check() {
    for (const [q, offset] of [
      ['文', 0],
      ['AI', 40],
      ['QX', 0],
      ['测试', 80],
      ['test(s)', 500],
      ['Rare id!', 0],
      ['k', 50],
    ]) {
      for (const mode of ['papers', 'reading']) {
        const request = { q, mode, offset }
        assert.deepEqual(query(db, request, true), query(db, request, false))
      }
    }
  }
  assert(prepare(db))
  check()
  assert.equal(fill(db), 16)
  check()
  while (fill(db)) {}
  check()
  db.exec("UPDATE pages SET body='AI 测试。' WHERE num < 8")
  check()
})
test('Sorted note keys survive filters, reassignment, trash and crossing the cache limit', async (t) => {
  const store = library(t)
  const { db } = store
  const id = store.importPDF(Buffer.from('%PDF-note'), 'Note.pdf').id
  const insert = db.prepare("INSERT INTO records VALUES(?,'note',?,?,?)")
  const add = (i) =>
    insert.run(
      id,
      'n' + i,
      JSON.stringify({ title: 'FAÇADE ' + i, topic: 'A  B', html: '<p>Étude <b>AI</b></p>' }),
      i % 7,
    )
  store.tx(() => {
    for (let i = 0; i < 65; i++) add(i)
  })
  const client = service(store.root)
  const compare = async (args = {}) => {
    const request = { mode: 'deskNotes', q: 'Étude', ...args }
    const answer = await client.search(request)
    assert.deepEqual(answer, findNotes(db, request))
    return answer
  }
  try {
    const first = await compare()
    assert.equal(first.items[0].excerpt, 'Étude AI')
    const entry = first.items[0]
    await compare({ q: 'A B', offset: 30 })
    await compare({ q: 'façade', loose: true })
    db.prepare('UPDATE records SET updated=-1 WHERE id=?').run(entry.id)
    assert.notEqual((await compare()).items[0].id, entry.id)
    store.patch(id, { deleted: 1 })
    assert.equal((await compare()).count, 0)
    assert.equal(await compare({ entry }), null)
    store.patch(id, { deleted: 0, metadata: { folder: 'x' } })
    assert.equal((await compare({ loose: true })).count, 0)
    await compare({ folder: 'x' })
    store.tx(() => {
      for (let i = 65; i < 12002; i++) add(i)
    })
    assert.equal((await compare({ offset: 12000 })).items.length, 2)
    assert.equal((await compare({ q: 'façade' })).count, 12002)
  } finally {
    await client.close()
  }
})
test('Literal ASCII excerpts fold only ASCII, preserving punctuation, Unicode and block identity', () => {
  const queries = ['K', 'S', 'i', 'a\\b[]()*+?.^$|{}', 'a\nb', 'βB', 'KÜ', 'x'.repeat(1025)]
  for (const q of queries) {
    const letters = q.replace(/[a-z]/g, (x) => x.toUpperCase())
    const blocks = ['來源 K ſ İ ı κ Ü 𐐀', '中文 ' + letters + ' 结果'].map((text) => ({ text }))
    const body = blocks.map((b) => b.text).join(' ')
    const hit = locator(q)(body, blocks)
    assert.equal(hit.block, 1)
    assert.equal(hit.match, letters)
    assert.equal(fold(hit.match), fold(q))
    assert.equal(locator(q)(blocks[0].text, []), null)
  }
})
