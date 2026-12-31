'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { catalogue, searchSources, textMatches } = require('../src/vision-index.js')
const { tablePage } = require('../src/table-evidence.js')
const { numericSources } = require('../src/numeric-sources.js')

test('source prefilters retain captions, formula numbers, lists and references in both languages', () => {
  const lines = [
    '  TABLE  IV: Methods',
    '（3.1）',
    'x ∑ y (4a)',
    '[18] Reader',
    'See FIGS. 12a, 13 and 14. Compare 表 8、9 and 式（5）. [3, 12]',
    'Only ordinary prose.',
  ]
  const blocks = lines.map((text, i) => ({ text, x: 0.4, bottom: 0.12 * i }))
  const { entries, mentions } = catalogue([{ num: 1, blocks }])
  assert.deepEqual(
    entries.map((e) => e.tag),
    ['tableiv', 'eq3.1', 'eq4a', 'ref18'],
  )
  for (const key of ['fig12a', 'fig12', 'fig13', 'fig14', 'table8', 'table9', 'eq5', 'ref3', 'ref12'])
    assert.deepEqual(
      mentions.get(key)?.map((x) => x.text),
      [lines[4]],
      key,
    )
})

test('label matching checks original word boundaries and folded spaces after the literal prefilter', () => {
  const rows = [
    'pre-  TRAINING',
    'pre\u00a0training',
    'pre-trainingX',
    '测试---数据',
    'Xpre training and pre-training',
  ].map((s, i) => ({ key: String(i), text: 'Additional evidence from the text. ' + s + '.' }))
  assert.deepEqual(textMatches(rows, 'pre training', rows[0]), [rows[1], rows[4]])
  assert.deepEqual(textMatches(rows, '测试 数据', rows[0]), [rows[3]])
  assert.deepEqual(textMatches(rows, '  ', rows[0]), [])
})

test('caption searches invalidate changed text, page number and position without leaking between lists', () => {
  const rows = [
    { page: 2, text: 'Figure 1: Example.', kind: 'fig', tag: 'fig1' },
    { page: 4, text: 'Table 1: Example.', kind: 'table', tag: 'table1' },
  ]
  assert.deepEqual(searchSources(rows, 'all', 'example'), rows)
  rows[0].text = 'Figure 1: Corrected.'
  rows[0].page = 3
  assert.deepEqual(searchSources(rows, 'fig', 'p. 2'), [])
  assert.deepEqual(searchSources(rows, 'all', 'EXAMPLE'), [rows[1]])
  rows.reverse()
  assert.deepEqual(searchSources(rows, 'all', 'corrected'), [rows[1]])
  assert.deepEqual(searchSources(rows, 'all', '图 1'), [rows[1]])
  assert.deepEqual(searchSources([{ ...rows[1], text: 'Other' }], 'all', 'corrected'), [])
})

function table() {
  const blocks = [{ text: 'Table 4: Measurements', x: 0.1, y: 0.1, bottom: 0.11 }]
  for (const [i, row] of [
    ['Method', 'CPU', 'GPU'],
    ['A', '0.10', '0.20'],
    ['B', '0.20', '0.30'],
    ['C', '0.40', '0.60'],
  ].entries()) {
    for (const [col, text] of row.entries())
      blocks.push({ text, x: 0.1 + col * 0.1, y: 0.12 + i * 0.02, bottom: 0.13 + i * 0.02 })
  }
  return { num: 1, blocks, body: blocks.map((b) => b.text).join('\n') }
}
function lookup(p, question = 'Report the values in Table 4.') {
  const scope = { page: 1, scope: 'page' }
  return numericSources(
    { ...scope, role: 'assistant', content: '0.20 [p. 1]' },
    { ...scope, role: 'user', content: question },
    [p],
    '0.20',
  ).hits
}

test('aligned table drafts and numeric checks discard stale rows and coordinates', () => {
  for (const damage of [
    (p) => {
      p.body = 'other body'
    },
    (p) => {
      p.blocks[1].text = 'Edited'
    },
    (p) => {
      p.blocks[1].x = NaN
    },
    (p) => {
      p.blocks[1].bottom = 1.5
    },
    (p) => {
      p.blocks[1].y = -1
    },
    (p) => {
      p.blocks.pop()
    },
    (p) => {
      p.blocks[0] = p.blocks[1]
    },
  ]) {
    const p = table()
    assert.match(tablePage(p, 'table4'), /A \| 0.10 \| 0.20/)
    assert.deepEqual(
      lookup(p).map((hit) => hit.cell.column),
      ['GPU', 'CPU'],
    )
    assert.equal(tablePage(p, 'table5'), undefined)
    assert(lookup(p, 'Report values in Table 5.').every((hit) => !hit.cell))
    damage(p)
    assert.equal(tablePage(p, 'table4'), undefined)
    assert(lookup(p).every((hit) => !hit.cell))
  }
})

test('cached anchors never grant access to OCR, a modified result, or a different paper', () => {
  const p = table()
  lookup(p)[0].cell.column = 'bad'
  assert.equal(lookup(p)[0].cell.column, 'GPU')
  p.ocrActive = true
  assert.deepEqual(lookup(p), [])
  const other = table()
  other.blocks[3].text = 'Other'
  other.body = other.blocks.map((b) => b.text).join('\n')
  assert.equal(lookup(other)[0].cell.column, 'Other')
})

test('successive numeric matches share only previously verified block prefixes', () => {
  const blocks = ['a 0.20, 0.20', 'b 0.20', 'c 0.20', 'd 0.20'].map((text, i) => ({ text, y: i / 4 }))
  const p = { blocks, body: blocks.map((b) => b.text).join('\n') }
  blocks[1].y = NaN
  assert.deepEqual(
    lookup(p, 'Which?').map((h) => h.block),
    [0, 0, -1, 2, 3],
  )
  blocks[2].text = 'edited'
  assert.deepEqual(
    lookup(p, 'Which?').map((h) => h.block),
    [0, 0, -1, -1, -1],
  )
})
