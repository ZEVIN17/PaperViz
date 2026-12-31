const test = require('node:test')
const assert = require('node:assert/strict')
const { selectEvidence } = require('../src/research.js')

function warm(pages) {
  for (const q of ['th', 'thr', 'thro', 'throu', 'throug', 'through']) selectEvidence(pages, q)
}
function check(pages, queries) {
  warm(pages)
  for (const q of queries) {
    // Fresh identities use the direct scan. Compare all material, not just the top hit.
    const direct = selectEvidence(structuredClone(pages), q, 3)
    assert.deepEqual(selectEvidence(pages, q, 3), direct, q)
  }
}

test('editing a related-pages draft preserves word boundaries, normalization and non-overlapping counts', () => {
  const pages = [
    'Xfoo-foo-foo and xpre-training. 哈哈哈哈',
    'pre-training gauges3 测试 结果 数据集',
    '哈！哈哈哈哈哈 Xgauges gauge11 ＡＢＣＤ',
    'abcde abcds! 模型 gauge datasets',
    'foo-foo, pre-training, state-of-the-art. 预训练',
    'state-of-the-art. Gauges. 哈哈。 哈哈哈',
    '9gauge Ｆｏｏ-ｆｏｏ state-of-the-artistic gauge',
    'other material',
  ].map((body, i) => ({ num: i + 1, body }))
  check(pages, [
    '哈啊',
    '哈哈',
    '哈哈哈哈 gauge',
    'foo-foo',
    'abcd',
    'gauge',
    'state-of-the-art',
    'pre-training',
    '预训练模型',
    '数据集和结果',
    'pre-training gauges3 哈哈',
  ])
  assert.deepEqual(selectEvidence(pages, 'foo-foo').pages, [5, 7])
  assert.deepEqual(selectEvidence(pages, 'gauge').pages, [2, 4, 6])
})

test('three-way selection preserves page-distance tie breaks, missing pages, and OCR updates', () => {
  const pages = Array.from({ length: 30 }, (_, i) => ({ num: i + 1, body: 'common result' }))
  warm(pages)
  assert.deepEqual(selectEvidence(pages, 'common', 15).pages, [14, 15, 16])
  pages[14] = undefined
  assert.deepEqual(selectEvidence(pages, 'common', 15).pages, [13, 14, 16])
  pages[17].body = 'accuracy OCR'
  check(pages, ['common', 'accuracy', 'accuracy here', 'p. 15', 'pp. 18–22'])
  assert.deepEqual(selectEvidence(pages, 'accuracy'), {
    pages: [18],
    context: '[p. 18] accuracy OCR',
    partial: true,
  })
  pages[17].body = 'replaced'
  pages[0].body = 'corrected accuracy'
  assert.deepEqual(selectEvidence(pages, 'accuracy', 18).pages, [1])
})

test('an offset that cannot fit is still found by scanning the entire page', () => {
  const pages = [65535, 65536, 131072].map((size) => ({ body: ' '.repeat(size - 6) + 'metric' }))
  warm(pages)
  assert.deepEqual(selectEvidence(pages, 'metric').pages, [1, 2, 3])
})
