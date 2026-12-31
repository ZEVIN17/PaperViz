'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { Store } = require('../desktop/store.cjs')
const { change } = require('../desktop/ocr-index.cjs')
const result = { text: 'Recognized text\n\nA second line', confidence: 83 }
function create(t, body = 'An equation with β₂') {
  const stores = []
  const make = () => {
    const store = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'pv-ocr-index-')))
    stores.push(store)
    return store
  }
  t.after(() => {
    for (const store of stores) {
      store.close()
      fs.rmSync(store.root, { recursive: true, force: true })
    }
  })
  const store = make()
  const paper = store.importPDF(Buffer.from('%PDF-isolated'), 'source.pdf').id
  const original = {
    num: 1,
    width: 620,
    height: 832,
    body,
    blocks: body ? [{ text: body, y: 0.41, x: 0.153, bottom: 0.419, italic: true }] : [],
  }
  store.index(paper, 1, original)
  const apply = (action, expected = original, target = store, data = result) =>
    change(target, { paper, num: 1, expected, action, result: data })
  return { store, paper, original, apply, make }
}
test('nonempty text cannot be silently replaced, even with repeated recognition', (t) => {
  const { store, paper, original, apply } = create(t)
  assert.throws(() => apply('empty'), /Page changed/)
  const accepted = apply('accept')
  assert.deepEqual(store.pages(paper), [accepted])
  const fresh = apply('accept', accepted, store, { text: 'Second reading', confidence: 90 })
  assert.equal(fresh.body, 'Second reading')
  const restored = apply('switch', fresh)
  assert.equal(restored.body, original.body)
  assert.deepEqual(restored.blocks, original.blocks)
  assert.equal(restored.confidence, undefined)
  assert(!Object.hasOwn(restored, 'ocrAlternate'))
  assert.equal(apply('switch', restored).body, 'Second reading')
})
test('the selected text alone is searchable, the alternate survives a backup', (t) => {
  const { store, paper, apply, make } = create(t, '')
  const active = apply('empty')
  assert.equal(store.list('Recognized').papers.length, 1)
  assert.equal(active.confidence, 83)
  const next = make()
  next.restore(store.backup())
  const native = apply('switch', active, next)
  assert.equal(native.body, '')
  assert.deepEqual(native.blocks, [])
  assert.equal(next.list('Recognized').papers.length, 0)
  const returned = apply('switch', native, next)
  assert.equal(returned.body, result.text)
  assert.equal(next.list('Recognized').papers.length, 1)
  assert.deepEqual(store.read(paper), next.read(paper))
})
test('late, stale and failed OCR callbacks leave newer text and the original layout intact', (t) => {
  const { paper, store, original, apply } = create(t)
  const update = apply('accept')
  assert.throws(() => apply('accept', original), /Page changed/)
  store.db.exec(
    "CREATE TRIGGER reject_page BEFORE INSERT ON pages BEGIN SELECT RAISE(ABORT,'disk full'); END",
  )
  assert.throws(() => apply('switch', update), /disk full/)
  assert.deepEqual(store.pages(paper), [update])
  store.db.exec('DROP TRIGGER reject_page')
  const reverted = apply('switch', update)
  assert.throws(() => apply('accept', original), /Page changed/)
  assert.deepEqual(reverted.blocks, original.blocks)
  store.patch(paper, { deleted: Date.now() })
  assert.throws(() => apply('switch', reverted), /Page changed/)
})
test('the page number and immutable document id determine the OCR target', (t) => {
  const { paper, store, original, apply } = create(t)
  store.index(paper, 2, { ...original, num: 2 })
  assert.throws(
    () => change(store, { paper, num: 2, expected: original, result, action: 'accept' }),
    /Page changed/,
  )
  assert.throws(() => apply('accept', original, store, { text: ' ', confidence: 10 }), /Invalid OCR/)
  assert.throws(() => apply('accept', original, store, { text: 'content', confidence: 500 }), /Invalid OCR/)
  assert.deepEqual(store.pages(paper), [original, { ...original, num: 2 }])
})
