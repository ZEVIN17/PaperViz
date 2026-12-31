const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { WasmPdfDocument } = require('pdf-oxide-wasm')

const fixture = (count = 4) =>
  Array.from({ length: count }, (_, i) =>
    [
      { text: 'Journal of Quiet Studies', x: 0.08, y: 0.04, bottom: 0.055 },
      { text: 'ISSUE 14', x: 0.78, y: 0.04, bottom: 0.055 },
      { text: 'Different result ' + (i + 1), x: 0.08, y: 0.19, bottom: 0.21 },
      { text: 'Release / CC BY 4.0', x: 0.08, y: 0.94, bottom: 0.952 },
      { text: String(i + 1), x: 0.91, y: 0.94, bottom: 0.952 },
    ].map((row, j) => ({ ...row, page: i + 1, key: i + 1 + '-' + j, pageWidth: 612, pageHeight: 792 })),
  ).flat()
async function run(items, overrides = {}) {
  const { translateBlocks } = await import('../src/translator.js')
  const out = {},
    calls = []
  await translateBlocks(items, {
    active: () => true,
    query: async (text) => {
      calls.push(text)
      return text
        .replaceAll('Journal of Quiet Studies', '静观期刊')
        .replaceAll('ISSUE', '期号')
        .replaceAll('Release', '许可')
    },
    write: (next) => {
      for (const key of Object.keys(next)) assert(!Object.hasOwn(out, key), 'Duplicate write ' + key)
      Object.assign(out, next)
    },
    ...overrides,
  })
  return { out, calls, times: (term) => calls.join('\n').split(term).length - 1 }
}
test('one repeated publication line can cover separate keys after validation, preserving priority and page numbers', async () => {
  const items = fixture()
  const { out, calls, times } = await run(items, { priority: () => ({ page: 3, offset: 0.2 }) })
  assert.equal(calls.length, 4)
  assert(calls[0].includes('Different result 3') && calls[0].includes('ISSUE 14'))
  for (const term of ['Journal of Quiet Studies', 'ISSUE 14', 'Release / CC BY 4.0'])
    assert.equal(times(term), 1)
  assert.equal(Object.keys(out).length, items.length)
  for (let i = 1; i <= 4; i++) {
    assert.equal(out[i + '-0'], '静观期刊')
    assert.equal(out[i + '-1'], '期号 14')
    assert.equal(out[i + '-2'], 'Different result ' + i)
    assert.equal(out[i + '-3'], '许可 / CC BY 4.0')
    assert.equal(out[i + '-4'], String(i))
  }
})
test('never deduplicate body phrases, differing typography, mixed page sizes, changing titles or unstable runs', async () => {
  const variants = [
    (rows) => (rows[0].x += 0.00001),
    (rows) => (rows[0].y += 0.001),
    (rows) => (rows[0].bottom += 0.001),
    (rows) => rows[0].pageWidth++,
    (rows) => rows[0].pageHeight++,
    (rows) => (rows[0].font = 'Other face'),
    (rows) => (rows[0].italic = true),
    (rows) => delete rows[0].pageHeight,
    (rows) => {
      rows[0].text = 'Journal of Other Studies'
    },
    (rows) =>
      rows.forEach((b) => {
        if (b.page === 4) b.page = 5
      }),
    (rows) =>
      rows.forEach((b) => {
        if (b.key.endsWith('-0')) {
          b.y = 0.3
          b.bottom = 0.315
        }
      }),
  ]
  for (const mutate of variants) {
    const rows = fixture()
    mutate(rows)
    const { times } = await run(rows)
    assert.equal(times('Journal of '), 4, String(mutate))
    assert.equal(times('ISSUE 14'), 4, String(mutate))
  }
  assert.equal((await run(fixture(2))).times('ISSUE 14'), 2)
  const rows = fixture()
  for (const r of rows) {
    if (r.key.endsWith('-0')) r.text = 'Table 4. Patient outcome'
    if (r.key.endsWith('-3')) r.text = 'Baseline levels'
  }
  for (const term of ['Table 4. Patient outcome', 'ISSUE 14', 'Baseline levels'])
    assert.equal((await run(rows)).times(term), 4)
})
test('cancellation and broken markers never publish a bad imprint or a late result', async () => {
  const rows = fixture()
  let live = true
  const { out } = await run(rows, {
    active: () => live,
    query: async (s) => {
      live = false
      return s
    },
  })
  assert.deepEqual(Object.keys(out), ['1-4', '2-4', '3-4', '4-4'])
  const writes = {}
  await assert.rejects(
    () =>
      run(rows, {
        query: async (s) => s.replace('ISSUE 14', 'ISSUE 91 PV2⟧'),
        write: (v) => Object.assign(writes, v),
      }),
    /No usable translation/,
  )
  assert(!Object.keys(writes).some((k) => k.endsWith('-1')))
  // Neither a cancellation nor a later operation can seed a new request.
  assert.equal((await run(rows)).times('ISSUE 14'), 1)
})
test('bundled CC0 keeps all 71 exact independent values while omitting nine repeated margin strings', async () => {
  const { fastPages } = await import('../src/fast-pages.js')
  const { verbatim } = await import('../src/translator.js')
  const bytes = fs.readFileSync(path.resolve(__dirname, '../sample/The-Reading-Gap.pdf'))
  const fixture = require('./translation-layout/cc0.json')
  const pages = (await fastPages(bytes, WasmPdfDocument)).pages
  const blocks = pages.flatMap((p) =>
    p.blocks.map((b, i) => ({
      ...b,
      page: p.num,
      key: p.num + '-' + i,
      pageWidth: p.width,
      pageHeight: p.height,
    })),
  )
  const before = blocks.filter((b) => !verbatim(b.text))
  assert.equal(before.length, 51)
  let requested = 0
  const dict = new Map(fixture.pages.flat().map((b) => [b.text, b.translation]))
  const { out } = await run(blocks, {
    query: async (source) =>
      source
        .split('\n')
        .map((line) => {
          const [, mark, text] = /^(⟦PV\d+⟧ )?(.+)$/u.exec(line)
          assert(dict.has(text))
          requested++
          return (mark || '') + dict.get(text)
        })
        .join('\n'),
  })
  assert.equal(requested, 42)
  assert.equal(Object.keys(out).length, 71)
  for (const [i, list] of fixture.pages.entries())
    for (const [j, b] of list.entries()) assert.equal(out[i + 1 + '-' + j], b.translation)
})
test('trimming margins keeps repeated second batches reusable on a 100-page article', async () => {
  const pages = 100
  const rows = fixture(pages).flatMap((r) => {
    if (!r.key.endsWith('-2')) return [r]
    return Array.from({ length: 12 }, (_, i) => ({
      ...r,
      text: r.text + ' line ' + i,
      key: r.key + '-' + i,
      y: 0.1 + i * 0.05,
      bottom: 0.12 + i * 0.05,
    }))
  })
  const { calls, times, out } = await run(rows)
  assert.equal(calls.length, 101)
  assert.equal(times('Journal of Quiet Studies'), 1)
  assert.equal(times('Release / CC BY 4.0'), 1)
  assert.equal(times('Different result '), 1200)
  assert.equal(Object.keys(out).length, rows.length)
})
