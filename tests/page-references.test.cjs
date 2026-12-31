const { test } = require('node:test')
const assert = require('node:assert/strict')
const { format } = require('../desktop/connect/ai.cjs')
const translator = import('../src/translator.js')

test('page references change script only when the underlying reference and other values agree', async () => {
  const { verifiedPassage: verify, numericTokens } = await translator
  const pairs = [
    ['page three', '第3页', '第三页'],
    ['Page 3', '第三页', '第3页'],
    ['See p. 3 and page twenty-one.', '见第3页及第21页。', '见第3页及第二十一页。'],
    ['the third page', '第三页', '第三页'],
    ['twenty first page', '第 21 页', '第二十一页'],
    ['page 21 and page five', '第21页和第5页', '第21页和第五页'],
    ['第3页', 'page three', 'page 3'],
    ['第三页', 'page 3', 'page three'],
    ['第 3 頁', 'the third page', 'the 3rd page'],
    ['第七十页', '70th page', 'seventieth page'],
    ['The first page had 1.30 mg.', '第1页有 1.30 mg。', '第一页有 1.30 mg。'],
    ['p. 42.', '第42页。', '第42页。'],
    ['p.3', '第三頁', '第3頁'],
    ['three pages', '三页', '三页'],
  ]
  for (const [source, answer, expected] of pairs) {
    assert.equal(verify(source, answer), expected, source)
    assert.equal(numericTokens(source), numericTokens(expected))
  }
  for (const [source, answer] of [
    ['page three', '第一页'],
    ['page three', '第三表'],
    ['page one, page two', '第二页，第一页'],
    ['page 03', '第3页'],
    ['page 3, table 2', '图 3，第2页'],
    ['第三页', 'on the first page'],
    ['the fourth page', '第3页'],
    ['page three, 3.01 mg', '第3页，3.1 mg'],
    ['page three', '第3页（3）'],
    ['page 7', '7'],
  ])
    assert.equal(verify(source, answer), null, source)
})
test('keep model numbers and page wording, retry only unusable numbered passages', async () => {
  const { translateBlocks } = await translator
  const rows = ['Value 6', 'See page three.', 'Result 3.41', 'Sample 12'].map((text, i) => ({
    page: 1,
    key: 'b' + i,
    text,
  }))
  const calls = [],
    batches = []
  await translateBlocks(rows, {
    active: () => true,
    write: async (entries) => batches.push(entries),
    query: async (input) => {
      calls.push(input)
      return calls.length === 1
        ? '⟦PV1⟧ 数值 6\n⟦PV2⟧ \n⟦PV3⟧ 结果 3.14\n⟦PV4⟧ ⟦PV'
        : '⟦PV1⟧ 见第3页。\n⟦PV2⟧ 样本 12'
    },
  })
  assert.deepEqual(batches, [
    { b0: '数值 6', b2: '结果 3.14' },
    { b1: '见第3页。', b3: '样本 12' },
  ])
  assert.deepEqual(calls.slice(1), ['⟦PV1⟧ See page three.\n⟦PV2⟧ Sample 12'])
})
test('a misplaced marker never allows a partial write, and a cancelled partial retry cannot restore stale values', async () => {
  const { translateBlocks } = await translator
  const rows = ['Value 6', 'See page three.'].map((text, i) => ({ page: 1, key: 'b' + i, text }))
  const texts = []
  await translateBlocks(rows, {
    active: () => true,
    query: async (input) =>
      input.startsWith('⟦PV1⟧')
        ? '⟦PV2⟧ 见第3页。\n⟦PV1⟧ 数值 6'
        : input.startsWith('Value')
          ? '值 6'
          : '第三页',
    write: (v) => texts.push(v),
  })
  assert.deepEqual(texts, [{ b0: '值 6' }, { b1: '第三页' }])
  let active = true,
    queries = 0
  const saved = {}
  await translateBlocks(rows, {
    active: () => active,
    write: (v) => {
      Object.assign(saved, v)
      active = false
    },
    query: async () => {
      queries++
      return '⟦PV1⟧ 值 6\n⟦PV2⟧ '
    },
  })
  assert.deepEqual(saved, { b0: '值 6' })
  assert.equal(queries, 1)
})
test('single passages and numbered batches use different, language-independent formatting guidance', () => {
  for (const lang of ['en', 'zh']) {
    const batch = format({ lang, text: '⟦PV1⟧ A\n⟦PV2⟧ B' }, true)
    assert.match(batch.instructions, /Start with ⟦PV1⟧/)
    assert.match(batch.instructions, /spelled-out numbers/)
    assert.doesNotMatch(format({ lang, text: 'A' }, true).instructions, /Start with ⟦PV1⟧/)
    assert.deepEqual(JSON.parse(batch.text), { source: '⟦PV1⟧ A\n⟦PV2⟧ B', glossary: '' })
  }
})
