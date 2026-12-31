'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { DatabaseSync } = require('node:sqlite')
const { selectedText, selectionPages } = require('../src/selection-pages.js')
const { historyFor, citationInfo } = require('../src/chat-context.js')
const { catalogue, frameFor } = require('../src/vision-index.js')
const { inspectPair } = require('../desktop/connect/compare.cjs')
const list = (n, fn) => Array.from({ length: n }, (_, i) => fn(i))

test('rectangle runs preserve first occurrence order and Unicode offsets', () => {
  const rects = list(512, (i) => ({ page: [5, 2, 3, 5, 9, null, 4, 2][i >> 6] }))
  const s = { sourcePages: [2, 1, 2], rects }
  assert.deepEqual(selectionPages(s, 8), [2, 1, 5, 3, 4])
  assert.deepEqual(selectionPages({ ...s, image: 'crop' }, 8), [2, 1])
  const spans = list(256, (i) => ({ page: 1 + (i >> 7), text: i % 2 ? '🧪' : ' 测量' }))
  const result = selectedText(spans)
  assert.equal(
    result.text,
    spans
      .map((s) => s.text)
      .join('')
      .trim(),
  )
  assert.deepEqual(result.pageBreaks, [
    spans
      .slice(0, 128)
      .map((s) => s.text)
      .join('')
      .trimStart().length,
  ])
})

test('backwards history collection returns the latest twelve eligible pairs chronologically', () => {
  const pairs = list(18, (i) => [
    { role: 'user', content: 'Q' + i },
    { role: 'assistant', content: 'A' + i },
  ])
  pairs[15][0].compare = {}
  pairs[16][1].scope = 'compare'
  pairs[17][0].partial = true
  const row = { messages: pairs.flat() }
  assert.deepEqual(historyFor(row, 0), pairs.slice(3, 15).flat())
  assert.deepEqual(historyFor(row, 21), pairs.slice(11, 15).flat())
})

test('readable-page citations respect gaps, invalid metadata and long reference lists', () => {
  for (const sourcePages of [
    list(20, (i) => i * 2 + 1),
    [3, 1, 2, , 3, NaN, 90, ...list(18, (i) => i + 5)],
  ]) {
    for (const length of [3, 8, 9, 50]) {
      const pages = list(length, (i) => i + 1)
      const content = pages.map((n) => '[p. ' + n + ']').join(' ')
      const info = citationInfo({ sourcePages, content, scope: 'readable', role: 'assistant' }, 40)
      const expected = [...new Set(sourcePages.filter((n) => Number.isSafeInteger(n) && n > 0 && n <= 40))]
      assert.deepEqual(info.context, expected)
      assert.notEqual(info.context, sourcePages)
      assert.deepEqual(
        [...info.cites],
        pages.filter((n) => expected.includes(n)),
      )
      assert.deepEqual(
        [...info.outside],
        pages.filter((n) => !expected.includes(n)),
      )
    }
  }
})

test('equidistant lines keep the first match for a single or double column crop', () => {
  const item = { kind: 'eq', y: 0.5, x: 0.1 }
  const line = { x: 0.1, y: 0.5, w: 0.3, text: 'Eq. (1)' }
  const wide = { ...line, w: 0.7 },
    right = { ...line, x: 0.53 }
  assert.equal(frameFor(item, [line, wide, right]).x, 0.045)
  assert.equal(frameFor(item, [wide, line, right]).x, 0.025)
})

test('both catalogue merge paths keep page order and isolated mention lists', () => {
  const records = list(1025, (i) => ({
    num: i + 1,
    blocks: [{ text: 'See Table 1.' }, { text: 'See Figure 2.' }],
  }))
  for (const n of [1023, 1024, 1025]) {
    const input = records.slice(0, n)
    const { blocks, mentions } = catalogue(input)
    assert.deepEqual(
      blocks.map((b) => b.page),
      list(n * 2, (i) => 1 + (i >> 1)),
    )
    assert.equal(mentions.get('table1').length, n)
    mentions.get('table1').pop()
    assert.equal(catalogue(input).mentions.get('table1').length, n)
  }
})

test('prepared comparisons never retain paper contents or cross connections', (t) => {
  const paper = 'a'.repeat(64),
    other = 'b'.repeat(64)
  const data = { paper, page: 1, compare: { paper: other, page: 1, text: 'excerpt' } }
  function store(title) {
    const db = new DatabaseSync(':memory:')
    t.after(() => db.close())
    db.exec('CREATE TABLE pages(paper,num,body); CREATE TABLE papers(id,title,deleted);')
    for (const id of [paper, other]) {
      db.prepare('INSERT INTO papers VALUES (?,?,0)').run(id, title)
      db.prepare('INSERT INTO pages VALUES (?,1,?)').run(id, 'excerpt')
    }
    return { db }
  }
  const first = store('First'),
    second = store('Second')
  assert.deepEqual(inspectPair(first, data), { ok: true, title: 'First' })
  assert.deepEqual(inspectPair(second, data), { ok: true, title: 'Second' })
  first.db.prepare('UPDATE pages SET body=? WHERE paper=?').run('changed', other)
  second.db.prepare('UPDATE papers SET deleted=1 WHERE id=?').run(paper)
  for (const s of [first, second]) assert.deepEqual(inspectPair(s, data), { ok: false })
})
