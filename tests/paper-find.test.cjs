'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')

async function matches(query, pages, from = 0, count = 24) {
  const { paperMatcher, resultSlice } = await import('../src/paper-find.js')
  const scan = paperMatcher(query)(pages)
  let result = scan.next()
  while (!result.done) result = scan.next()
  return resultSlice(result.value, from, count).map(({ page, start, end, index }) => [
    page.num,
    page.body.slice(start, end),
    index,
  ])
}

test('Paper Find folds only Kangxi radicals, preserving every raw UTF-16 offset', async () => {
  const radicals = Array.from({ length: 214 }, (_, i) => String.fromCharCode(0x2f00 + i)).join('')
  const unified = radicals.normalize('NFKC')
  assert.equal(unified.length, radicals.length)
  const pages = [{ num: 1, body: 'İ🪶' + radicals + ' x² ①' }]
  assert.deepEqual(await matches(unified, pages), [[1, radicals, 0]])
  for (const q of ['x2', '1']) assert.deepEqual(await matches(q, pages), [])
})

test('Paper Find keeps literal notation and repeated results in reading order with missing index pages', async () => {
  const pages = [{ num: 1, body: '(x+y) [3].'.repeat(25) }, null, { num: 3, body: '(X+Y)\n[3].' }]
  assert.deepEqual(await matches('(x+y) [3].', pages, 24), [
    [1, '(x+y) [3].', 24],
    [3, '(X+Y)\n[3].', 25],
  ])
})
