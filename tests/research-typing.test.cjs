const test = require('node:test')
const assert = require('node:assert/strict')
const { selectEvidence } = require('../src/research.js')
function fixture() {
  return Array.from({ length: 80 }, (_, i) => ({ num: i + 1, body: 'unrelated paragraph ' + i }))
}
test('term reuse follows in-place OCR, renumbered replacements, missing pages and document identities', () => {
  const a = fixture(),
    b = fixture()
  a[10].body = 'latency efficiency'
  b[61].body = 'latency performance'
  const ask = (pages, q = 'latency') => selectEvidence(pages, q)
  assert.deepEqual(ask(a).pages, [11])
  assert.deepEqual(ask(b).pages, [62])
  a[10].body = 'other'
  a[25] = { num: 26, body: 'latency accuracy' }
  assert.deepEqual(ask(a).pages, [26])
  a[25].num = 51
  assert.deepEqual(ask(a).pages, [1])
  a[25] = null
  a[18].body = 'latency'
  assert.deepEqual(ask(a).pages, [19])
  a[18].body = 'replaced'
  a[23].body = 'latency'
  assert.deepEqual(ask(a).pages, [24])
  assert.deepEqual(ask(a, 'p. 40').pages, [40])
  assert.deepEqual(ask(b).pages, [62])
})
test('sparse or malformed page records do not crash while typing', () => {
  const pages = fixture()
  pages[12].body = {}
  pages[75] = undefined
  pages[2].body = 'accuracy'
  const r = selectEvidence(pages, 'accuracy')
  assert.deepEqual(r.pages, [3])
  assert.equal(r.partial, true)
})
