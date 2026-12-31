'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { numericSources } = require('../src/numeric-sources.js')

function example() {
  const block = (text, x, bottom) => ({ text, x, y: bottom - 0.013, bottom })
  // Text order goes down columns before it goes across. The first two
  // identical values share a single physical text block.
  const blocks = [
    ['Method', 'Control', 'Matched', 'Second'],
    ['F1 WER', '61.00 61.00', '−0.73 ± 0.15   61.00', '61.00 –'],
    ['Group', 'North', 'South', 'West'],
    ['Weight', '65.00', '61.00', '71.20'],
  ].flatMap((column, i) =>
    column.map((value, j) => block(value, [0.11, 0.31, 0.55, 0.72][i], 0.14 + 0.018 * j)),
  )
  blocks.push(block('Table 8: Tests', 0.11, 0.22), block('Table 9: Weights', 0.55, 0.22))
  return { num: 1, blocks, body: blocks.map((b) => b.text).join('\n') }
}
function find(p, question, target = '61.00', selection) {
  const scope = selection ? 'selection' : 'related'
  const common = { page: 1, sourcePages: [1], scope }
  return numericSources(
    { role: 'assistant', content: 'Found ' + target + ' [p. 1]', ...common },
    { role: 'user', content: question, evidence: selection, ...common },
    [p],
    target,
  ).hits
}

test('the same value twice in a block and in a nearby grid has distinct cell identities', () => {
  const hits = find(example(), '表 8 里报告了什么？')
  assert.deepEqual(
    hits.map((h) => h.cell && [h.cell.caption, h.cell.row, h.cell.column]),
    [
      ['Table 8', 'Control', 'F1'],
      ['Table 8', 'Control', 'WER'],
      ['Table 8', 'Matched', 'WER'],
      ['Table 8', 'Second', 'F1'],
      undefined,
    ],
  )
  assert.equal(hits[0].block, hits[1].block)
  assert.equal(find(example(), 'Table 9?', '61.00').at(-1).cell.row, 'South')
  assert.equal(find(example(), 'Table 8', '0.15')[0].cell.column, 'F1')
})

test('do not add surrounding cell information to a private selection or ambiguous question', () => {
  const p = example()
  const evidence = { text: '61.00', page: 1, rects: [{ page: 1, y: 0.2 }] }
  const selection = find(p, 'Table 8', '61.00', evidence)
  assert.equal(selection.length, 1)
  assert.equal(selection[0].cell, undefined)
  assert.equal(selection[0].before + selection[0].after, '')
  for (const q of ['Table 8 and Table 9', 'What is the score?', '表 8、9', 'Table 1']) {
    const rows = find(p, q)
    assert.equal(rows.length, 5)
    assert(rows.every((row) => !row.cell))
  }
})

test('missing cells and stale block positions do not acquire a column name', () => {
  for (const keepText of [true, false]) {
    const p = example()
    p.blocks[5].text = '61.00'
    if (!keepText) p.body = p.blocks.map((b) => b.text).join('\n')
    const hits = find(p, 'Table 8')
    assert.equal(hits.length, keepText ? 5 : 4)
    assert(hits.every((h) => !h.cell))
  }
})
