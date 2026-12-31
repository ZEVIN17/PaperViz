'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { destinationFor, pageLabels } = require('../src/page-labels.js')
const page = (n) => ({ blocks: [{ text: String(n), x: 0.48, y: 0.922 }] })
const pages = [101, 102, 103, 104].map(page)
test('A second numbering system requires complete, consistent non-OCR page evidence', () => {
  const f = pageLabels(pages)
  assert(f.inferred)
  assert.equal(destinationFor('103', 4, f), 3)
  assert.equal(destinationFor(' #104 ', 4, f), 4)
  for (const replacement of [
    null,
    page(100),
    { ...page(102), ocrActive: true },
    { blocks: [...page(102).blocks, ...page(3).blocks] },
    { blocks: [{ text: '102', x: 0.42, y: 0.925 }] },
    { blocks: [{ text: '102', x: 0.48, y: 0.857 }] },
  ])
    assert.equal(pageLabels(pages.with(1, replacement)), null)
  assert.equal(pageLabels(pages.slice(0, 3)), null)
  assert.equal(pageLabels([1, 2, 3, 4].map(page)), null)
})
test('PDF ordinals remain stable across labels, restarts and conflicting number systems', () => {
  const declared = pageLabels(pages, ['i', '1', '2', '3'])
  assert.equal(destinationFor('1', 4, declared), 1)
  assert.equal(destinationFor('#1', 4, declared), 2)
  assert.equal(destinationFor('i', 4, declared), 1)
  assert.equal(destinationFor('88', 4, declared), null)
  const repeat = pageLabels(pages, ['1', '2', '1', '2'])
  assert.equal(destinationFor('#1', 4, repeat), null)
  assert.equal(destinationFor('101', 4, repeat), 1)
  const other = pageLabels(pages, ['i', 'ii', '101', 'β'])
  assert.equal(destinationFor('101', 4, other), null)
  assert.equal(destinationFor('#101', 4, other), null)
  assert.equal(destinationFor('β', 4, other), 4)
})
