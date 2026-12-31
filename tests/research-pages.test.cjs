const { test } = require('node:test')
const assert = require('node:assert/strict')
const { selectEvidence } = require('../src/research.js')
const pages = Array.from({ length: 20 }, (_, i) => ({
  num: i + 1,
  body: (i === 6 ? 'significance ' : '') + 'text' + (i + 1),
}))
function request(question, expected, incomplete = false) {
  const r = selectEvidence(pages, question, 20)
  assert.deepEqual(r.pages, expected, question)
  assert.equal(r.partial, incomplete, question)
  assert.equal(r.context, expected.map((n) => '[p. ' + n + '] ' + pages[n - 1].body).join('\n'))
}
test('lists of non-adjacent pages preserve every requested page in Chinese and English', () => {
  for (const q of [
    'pp. 3, 7, and 9',
    'pages 3,7 and 9',
    '第 3、7、9 页',
    '第３、７和９页',
    '第 3 页、7 页和 9 页',
  ])
    request(q, [3, 7, 9])
  request('Read pp. 3, 3, 7 and 7', [3, 7])
})
test('ranges mixed with lists report omitted, invalid, unavailable and duplicate pages', () => {
  request('pp. 3–5, 7', [3, 4, 5], true)
  request('第3至第4、9页', [3, 4, 9])
  request('pages 9 to 8 and 21', [8, 9], true)
  request('pp. 1-9999999999999999999999999999', [1, 2, 3], true)
  request('第23、27、29页', [], true)
  request('page 19 and page 21', [19], true)
})
test('decimal probabilities and numerals in words are not PDF destinations', () => {
  request('p. 0.05?', [20])
  request('Significance p. 0.001?', [7])
  request('significance in map2', [7])
  request('p. 2. Read the results.', [2])
})
