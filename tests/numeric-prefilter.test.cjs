const test = require('node:test')
const assert = require('node:assert/strict')
const { numericSources } = require('../src/numeric-sources.js')

const question = { role: 'user', scope: 'whole', page: 1, content: 'Values?' }
const reply = {
  role: 'assistant',
  scope: 'whole',
  page: 1,
  content: '-1,234.50e-2%, .50, 63% [p. 1] [p. 2] [p. 3]',
}

test('digit filtering preserves grouped numbers, exponent signs, narrow spaces and precision', () => {
  const pages = [
    { body: '1,234.50e-2% -1,234.50e-3% -1234.50e-2% 0.50 63 163% 63‰' },
    { body: '−1,234.50e−2\u202f％ .50 63 ％' },
    { body: '−1,234.50e−2\u202f％ .50 63 ％', ocrActive: true },
  ]
  for (const [needle, expected] of [
    ['-1,234.50e-2%', '−1,234.50e−2\u202f％'],
    ['.50', '.50'],
    ['63%', '63 ％'],
  ]) {
    const { hits, unavailable } = numericSources(reply, question, pages, needle)
    assert.equal(unavailable, true)
    assert.deepEqual(
      hits.map(({ page, match }) => [page, match]),
      [[2, expected]],
    )
  }
})

test('a dense page with a hit at the end retains its original block and neighbours', () => {
  const fill = '0.22 '.repeat(6500)
  const pages = [
    { body: fill },
    { body: fill + '\n63%', blocks: [{ text: fill }, { text: '63%', y: 0.96 }] },
    { body: '0 '.repeat(16384) },
  ]
  assert.deepEqual(numericSources(reply, question, pages, '63%'), {
    hits: [{ page: 2, block: 1, y: 0.96, before: fill.slice(-87) + '\n', match: '63%', after: '' }],
    unavailable: false,
    truncated: false,
  })
})

test('the first apparent match inside a reference or longer literal remains excluded', () => {
  const pages = [
    { body: 'Prior text [21, 23, 63] and [p. 63] then 63' },
    { body: 'Prior text [p.\n     63] and [1, 63]' },
    { body: '12.0 163 63.20 63% 63e3 -63 63' },
  ]
  const result = numericSources({ ...reply, content: '63 [p. 1] [p. 2] [p. 3]' }, question, pages, '63')
  assert.deepEqual(
    result.hits.map((hit) => hit.page),
    [1, 3],
  )
  assert(result.hits.every((hit) => hit.after === ''))
})
