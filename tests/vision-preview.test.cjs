const { test } = require('node:test')
const assert = require('node:assert/strict')
const preview = import('../src/vision-preview.js')
const fig = { page: 3, kind: 'fig', y: 0.45, x: 0.05, bottom: 0.5 }
const table = { page: 3, kind: 'table', y: 0.8, x: 0.05, bottom: 0.85 }
const lines = [
  {
    x: 0.06,
    y: 0.1,
    w: 0.6,
    bottom: 0.135,
    text: 'A paragraph that separates this figure from the one above it.',
  },
]
const current = () => true
async function fixture(overrides = {}) {
  const { createPreviewLoader } = await preview
  const calls = { render: 0, geometry: 0, crop: 0, full: 0, decode: 0 }
  const loader = createPreviewLoader({
    render: async (page) => {
      calls.render++
      return {
        page,
        toDataURL: () => {
          calls.full++
          return 'page-' + page
        },
      }
    },
    geometry: async () => {
      calls.geometry++
      return lines
    },
    crop: (canvas, area) => {
      calls.crop++
      return canvas.page + JSON.stringify(area)
    },
    decode: async () => {
      calls.decode++
    },
    ...overrides,
  })
  return { loader, calls }
}
test('Vision reuses one PDF page across figures, serializes full pages only on demand and bounds retention', async () => {
  const { loader, calls } = await fixture()
  const a = await loader.load(fig, current)
  const b = await loader.load(table, current)
  assert.notEqual(a.image, b.image)
  for (let i = 0; i < 80; i++) {
    const selected = await loader.load(i % 2 ? table : fig, current)
    assert.equal(selected.image, (i % 2 ? b : a).image)
  }
  assert.deepEqual(calls, { render: 1, geometry: 1, crop: 2, full: 0, decode: 2 })
  assert.equal((await loader.load({ page: 3 }, current)).image, 'page-3')
  await loader.load({ ...fig, page: 4 }, current)
  assert.equal((await loader.load(fig, current)).image, a.image)
  assert.equal(calls.render, 3)
  loader.clear()
  await loader.load(fig, current)
  assert.equal(calls.render, 4)
})
test('Concurrent selection coalesces page work and cancels stale selections before image encoding', async () => {
  const { loader, calls } = await fixture()
  const first = loader.load(fig, () => false)
  const second = loader.load(table, current)
  assert.equal(await first, undefined)
  assert.equal((await second).kind, 'table')
  assert.equal(calls.crop, 1)
  assert.equal(calls.render, 1)
})
test('A failed render can retry, and overlapping PDFs never share an image or geometry', async () => {
  let broken = true
  const a = await fixture({
    render: async () => {
      if (broken) throw Error('No bitmap')
      return { page: 'a' }
    },
  })
  const b = await fixture({ render: async () => ({ page: 'b' }) })
  await assert.rejects(a.loader.load(fig, current), /No bitmap/)
  broken = false
  assert.notEqual((await a.loader.load(fig, current)).image, (await b.loader.load(fig, current)).image)
})
test('Images exceeding the per-page cache budget are readable and never retained by the loader', async () => {
  let crops = 0
  const { loader } = await fixture({
    crop: () => {
      crops++
      return 'x'.repeat(6 * 1024 * 1024 + 1)
    },
  })
  assert.equal((await loader.load(fig, current)).image.length, 6 * 1024 * 1024 + 1)
  await loader.load(fig, current)
  assert.equal(crops, 2)
})
test('Vision catalogue rechecks cross-page disambiguation and invalidates replaced OCR blocks', async () => {
  const { catalogue } = await import('../src/vision-index.js')
  const a = { num: 1, blocks: [{ text: 'Fig. 1. It differs.' }] }
  const b = { num: 2, blocks: [{ text: 'Figure 1: A child caption.' }] }
  assert.equal(catalogue([a]).entries.length, 1)
  assert.deepEqual(
    catalogue([a, b]).entries.map((e) => e.page),
    [2],
  )
  assert.equal(catalogue([a, b]).mentions.get('fig1').length, 1)
  assert.equal(catalogue([a]).entries.length, 1)
  b.blocks = [{ text: 'Figure 2: A revision.' }]
  assert.deepEqual(
    catalogue([a, b]).entries.map((e) => e.tag),
    ['fig1', 'fig2'],
  )
})
test('Label matches stop at sixteen exact, ordered hits, allowing repeated non-word matches first', async () => {
  const { textMatches } = await import('../src/vision-index.js')
  const rows = Array.from({ length: 100 }, (_, i) => ({
    key: i,
    text: 'Inland, inland and adjacent measures are independent of land use here.',
  }))
  assert.deepEqual(textMatches(rows, 'land', rows[0]), rows.slice(1, 17))
  assert.deepEqual(textMatches(rows, 'adj', rows[0]), [])
})
test('Only trusted pages from the preview and the included three excerpts become clickable', async () => {
  const { figureEvidence } = await import('../src/vision-index.js')
  const q = {
    paper: 'this',
    page: 3,
    sourceText: 'Figure 1: [p. 9]',
    pinTitle: 'Private [p. 2]',
    image: 'picture',
  }
  const rows = [
    { paper: 'other', page: 5, text: 'foreign' },
    { page: 0, text: 'invalid' },
    { page: 1, text: 'First [p. 7]' },
    { page: 4, text: 'Last' },
    { page: 1, text: 'Repeated' },
    { page: 6, text: 'Not included' },
  ]
  const evidence = figureEvidence(q, rows, 'this', 9)
  assert.deepEqual(evidence.sourcePages, [3, 1, 4])
  assert.equal(evidence.text, '[p. 3] Figure 1: [p. 9]\n[p. 1] First [p. 7]\n[p. 4] Last\n[p. 1] Repeated')
  assert.equal(figureEvidence(q, rows, 'other', 9), null)
  assert.equal(figureEvidence(q, rows, 'this', 2), null)
})
