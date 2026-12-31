const { test } = require('node:test')
const assert = require('node:assert/strict')
const { selectEvidence } = require('../src/research.js')
const { researchPlan } = require('../desktop/connect/reading.cjs')

const block = (x, bottom, text) => ({ x, bottom, y: bottom - 0.011, text })
const page = (num, blocks) => ({ num, blocks, body: blocks.map((b) => b.text).join('\n') })
function paired() {
  const rows = [
    ['Method', 'CPU GPU', 'Group', 'Precision'],
    ['A', '−0.08 1.20', 'Alpha', '32%'],
    ['B', '0.01 ± 0.02 10.0', 'Beta', '87%'],
    ['C', '5.00 –', 'Gamma', '22%'],
  ]
  const cells = rows.flatMap((row, i) =>
    row.map((s, j) => block([0.15, 0.34, 0.56, 0.75][j], 0.1 + i * 0.015, s)),
  )
  return page(2, [
    ...cells,
    block(0.12, 0.18, 'Table 2: Speeds in s'),
    block(0.52, 0.18, 'Table 13: Results'),
  ])
}
function ask(p, q = 'What are the CPU and GPU values for A and B in Table 2?') {
  return selectEvidence([{ num: 1, body: 'Table 2 CPU GPU CPU GPU values' }, p], q)
}
test('a literal column lookup keeps all page text but aligns rows without mixing the adjacent table', () => {
  const p = paired()
  const r = ask(p)
  assert.deepEqual(r.pages, [2])
  assert.match(r.context, /A \| −0.08 \| 1.20/)
  assert.match(r.context, /B \| 0.01 ± 0.02 \| 10.0/)
  assert.match(r.context, /C \| 5.00 \| –/)
  assert.equal(
    r.context.split('\n').find((s) => s.startsWith('A |')),
    'A | −0.08 | 1.20',
  )
  const tokens = (s) => s.replaceAll(' | ', ' ').trim().split(/\s+/).sort()
  assert.deepEqual(tokens(r.context.slice(7)), tokens(p.body))
  assert.match(ask(p, '请核对表 13 的每个精度值').context, /Beta \| 87%/)
})
test('full width tables with a caption above and mixed block widths retain every ordered header', () => {
  const p = page(2, [
    block(0.12, 0.15, 'Table 2: Metrics'),
    ...[
      ['Group', 'ACC F1', 'WER'],
      ['A', '12% 4.0', '90'],
      ['B 23%', '5.1', '80'],
      ['C', '56% 0.1', '55'],
    ].flatMap((r, i) => r.map((s, j) => block([0.18, 0.39, 0.69][j], 0.18 + i * 0.015, s))),
  ])
  const r = ask(p)
  assert.match(r.context, /Group \| ACC \| F1 \| WER/)
  assert.match(r.context, /B \| 23% \| 5.1 \| 80/)
})
test('incomplete, ambiguous and stale geometry leaves the original indexed text intact', () => {
  for (const modify of [
    (p) => p.blocks.splice(5, 1),
    (p) => p.blocks.push(block(0.1, 0.24, 'Table 2: Other values')),
    (p) => (p.blocks[5].x = NaN),
    (p) => (p.blocks[5].text = '7.99'),
    (p) => (p.blocks[1].text = 'Two merged headers CPU GPU'),
    (p) => (p.blocks[7].text = '01'),
  ]) {
    const p = paired()
    modify(p)
    p.body = p.blocks.map((b) => b.text).join('\n')
    if (p.blocks[7]?.text === '01') p.body = 'OCR replacement text Table 2'
    const r = ask(p)
    assert(!r.context.includes(' | '))
    if (r.pages.includes(2)) assert(r.context.includes(p.body))
  }
})
test('explicit page and multiple references keep their separate scope', () => {
  const p = paired()
  assert.deepEqual(ask(p, 'Read page 1, even if Table 2 gives values').pages, [1])
  assert(!ask(p, 'Tables 2 and 13 show which values?').context.includes(' | '))
  assert(!ask(p, 'Explain why Table 2 changed across the whole study').context.includes(' | '))
})
test('the table-specific method requires all named rows, missing values and units', () => {
  for (const q of ['请核对表 2 的数值', 'Report Table 2 for all methods']) {
    const hint = researchPlan(q, false, true).purpose
    assert(!researchPlan(q).purpose.includes('each requested row'))
    assert.match(hint, /each requested row/)
    assert.match(hint, /missing/)
  }
  assert(!researchPlan('Explain this table.').purpose.includes('each requested row'))
})
test('an adjacent prose sentence is retained and embedded measurements cannot become row names', () => {
  const p = paired()
  p.blocks.push(block(0.15, 0.075, 'Here are the pre-training results.'))
  p.body = p.blocks.map((b) => b.text).join('\n')
  const r = ask(p)
  assert.match(r.context, /A \| −0.08 \| 1.20/)
  assert(r.context.includes('pre-training'))
  p.blocks[4].text = 'A 45.2 ± 0.7 earlier'
  p.body = p.blocks.map((b) => b.text).join('\n')
  assert(!ask(p).context.includes(' | '))
})

test('unverified page text and copied delimiters cannot enable the experimental table guide', () => {
  const { format } = require('../desktop/connect/ai.cjs')
  const question = 'Report Table 2 scores.'
  const material = ask(paired(), question)
  const hint = (input) =>
    JSON.parse(format({ question, ...input }).text).purpose.includes('each requested row')
  assert.equal(hint({ ...material, scope: 'related' }), true)
  assert.equal(hint({ ...material, scope: 'whole' }), false)
  assert.equal(hint({ scope: 'related', context: material.context }), false)
  assert.equal(hint({ scope: 'related', context: material.context, tableAligned: 'yes' }), false)
})
