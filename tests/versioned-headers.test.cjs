const { test } = require('node:test')
const assert = require('node:assert/strict')
const { translateBlocks } = require('../src/translator.js')
const fixture = (n = 5) =>
  Array.from({ length: n }, (_, i) =>
    [
      { text: 'Almanac', x: 0.075, y: 0.03 + i * Number.EPSILON, bottom: 0.054 },
      { text: 'Field v2.01 / Reference', x: 0.68, y: 0.041, bottom: 0.055 },
      { text: 'Chapter ' + (i + 1), x: 0.1, y: 0.12, bottom: 0.14 },
      { text: 'Repeated body text', x: 0.1, y: 0.3, bottom: 0.33 },
      { text: 'Appendix ' + (i + 1), x: 0.08, y: 0.94, bottom: 0.955 },
      { text: String(i + 1).padStart(2, '0') + ' / ' + n, x: 0.84, y: 0.94, bottom: 0.955 },
    ].map((b, k) => ({ ...b, key: i + '-' + k, page: i + 1, pageWidth: 580, pageHeight: 748 })),
  )
async function measure(pages, options = {}) {
  const calls = [],
    saved = new Map()
  await translateBlocks(pages.flat(), {
    concurrency: 4,
    active: () => true,
    priority: () => 3,
    query: async (text) => {
      calls.push(text)
      return text.replaceAll('Almanac', '年鉴').replaceAll('Field', '野外')
    },
    write: async (rows) => {
      for (const [k, v] of Object.entries(rows)) {
        assert(!saved.has(k), 'duplicate entry ' + k)
        saved.set(k, v)
      }
    },
    ...options,
  })
  return { calls, saved, hits: (s) => calls.filter((c) => c.includes(s)).length }
}
test('retain versioned titles that provide terminology for ambiguous short labels', async () => {
  const pages = fixture()
  for (const [i, page] of pages.entries()) {
    page[1].text = 'Clinical trial v2.0'
    page[2].text = 'Arm ' + String.fromCharCode(65 + i)
  }
  const { saved } = await measure(pages, {
    query: async (text) => text.replace('Arm', text.includes('Clinical trial') ? '试验组' : '手臂'),
  })
  for (const [i] of pages.entries())
    assert.equal(saved.get(i + '-2'), '试验组 ' + String.fromCharCode(65 + i))
})

test('retain separate versioned page labels on changed or uncertain pages', async () => {
  for (const edit of [
    (z) => z.pop(),
    (z) => (z[5].text = '2 / 5'),
    (z) => (z[5].text = '01 / 6'),
    (z) => (z[5].bottom = 2),
    (z) => (z[5].x = NaN),
    (z) => z[0].pageWidth++,
    (z) => (z[1].text = 'Field v3.0 / Reference'),
    (z) => (z[0].italic = true),
    (z) => (z[0].bottom += 1e-7),
    (z) => (z[1].x += 1e-9),
    (z) => (z[0].y += 1e-6),
    (z) => (z[2].ocrVersion = 'changed'),
    (z) => (z[0].ocrActive = true),
    (z) => (z[3].text = 'Field v2.01 / Reference'),
    (z) => (z[2].y = 0.082),
  ]) {
    const pages = fixture()
    edit(pages[0])
    const { hits, saved } = await measure(pages)
    assert.equal(hits('Almanac'), 5, edit.toString())
    assert.equal(saved.size, pages.flat().length)
  }
  const three = await measure(fixture(3))
  assert.equal(three.hits('Field'), 3)
  const rows = fixture()
  for (const p of rows) p[1].text = 'Table 1 / Control'
  assert.equal((await measure(rows)).hits('Table 1'), 5)
})
test('a rejected label is held on each page and never stored', async () => {
  const issues = []
  const { saved } = await measure(fixture(), {
    query: async (text) => text.replaceAll('Field v2.01 / Reference', 'I cannot translate this request.'),
    onIssue: (rows) => issues.push(...rows),
  })
  assert.deepEqual(issues.map((i) => i.key).sort(), ['0-1', '1-1', '2-1', '3-1', '4-1'])
  assert.equal(saved.size, 25)
  for (const { key, source } of issues) {
    assert.equal(source, 'Field v2.01 / Reference')
    assert(!saved.has(key))
  }
})
