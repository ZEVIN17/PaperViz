const test = require('node:test')
const assert = require('node:assert/strict')
const { textMask } = require('../src/page-geometry.js')
const { translateBlocks } = require('../src/translator.js')
const { typeset } = require('../src/typeset.js')

function column(count, width = 240) {
  const rows = Array.from({ length: count }, (_, i) => ({
    x: 15,
    y: 30 + i * 12,
    end: 15 + width,
    size: 10,
  }))
  const runs = rows.map((r, i) => ({ ...r, operator: i, key: 'Paragraph', line: i, supported: true }))
  const block = { text: 'A paragraph in a narrow column.' }
  const geometry = { runs: [...runs], obstacles: [], width: 550, height: 800 }
  const render = (value) =>
    typeset({ num: 1, blocks: [block], translations: [value] }, geometry, (s) => Array.from(s).length, [
      { rows, runs, index: 0, block, supported: true },
    ])
  return { geometry, rows, render }
}

test('shorter Chinese prose uses the available height without eating the gutter or moving the source', () => {
  const { rows, geometry, render } = column(19)
  geometry.runs.push({ x: 261, y: 90, end: 400, key: 'Adjacent', size: 10, operator: 22 })
  const value = '两组的结果与图中数值一致。'.repeat(21)
  const { items, hidden } = render(value)
  const item = items[0]
  assert.equal(item.kind, 'placed')
  assert.equal(item.fragments.map((f) => f.text).join(''), value)
  assert.equal(item.fragments[0].y, rows[0].y)
  assert.equal(item.fragments.at(-1).y, rows.at(-1).y)
  for (const [i, f] of item.fragments.entries()) {
    assert.ok(f.x >= 15 && f.x + f.width <= 256)
    if (i) assert.ok(f.y - item.fragments[i - 1].y <= 1.65 * f.size)
  }
  assert.equal(item.rects.length, 19)
  assert.equal(hidden.has(22), false)
})

test('do not paint through a retained inline glyph, an image, or an adjacent column', () => {
  const { geometry, render } = column(1, 200)
  geometry.runs.push({ key: '∗', size: 8, x: 19, y: 26, end: 24, operator: 100 })
  geometry.obstacles.push({ x: 168, y: 21, w: 89, h: 20 })
  const item = render('此处保留符号和插图').items[0]
  assert.equal(item.kind, 'placed')
  assert.ok(item.fragments.every((f) => f.x >= 24 && f.x + f.width < 168))
})

test('a translated heading cannot cover two cells with a retained label between them', () => {
  const { geometry, render } = column(1, 103)
  geometry.runs.push({ key: 'x', size: 9, x: 54, y: 30, end: 71, operator: 18 })
  const layout = render('完整译文不能被裁剪')
  assert.equal(layout.hidden.size, 0)
  assert.equal(layout.notes[0].value, '完整译文不能被裁剪')
})

test('standalone formula fragments stay in the PDF, adjacent explanations still reach the provider', async () => {
  const symbols = ['P(y | x) = f(x)', '·p(z | y, d)', '{z', 'ϕ(d)', 'ð4Þ', 'j¼1', 'arg max', 'xðt þ 1Þ']
  const prose = ['Control', 'The result is f(x).', 'P(x) is positive.', '图注含有 y = 3。', 'Group label']
  const rows = [...symbols, ...prose].map((text, key) => ({ page: 1, key, text }))
  const inputs = []
  const saved = {}
  await translateBlocks(rows, {
    active: () => true,
    query: async (text) => {
      inputs.push(text)
      return text.replace('Control', '对照')
    },
    write: async (delta) => Object.assign(saved, delta),
  })
  assert.deepEqual(inputs, [prose.map((text, i) => '⟦PV' + (i + 1) + '⟧ ' + text).join('\n')])
  for (let i = 0; i < symbols.length; i++) assert.equal(saved[i], symbols[i])
  assert.equal(saved[symbols.length], '对照')
})

test('the display mask follows text operations across optimized paths, repeated callbacks and chunks', () => {
  const runs = [
    { operator: 3, text: 'A' },
    { operator: 7, text: '∑' },
    { operator: 11, text: 'B' },
  ]
  const list = { fnArray: [10, 44, 91, 37], argsArray: [[], [[{ unicode: 'A' }]], [], []] }
  const mask = textMask(runs, new Set([3, 11]), 44)
  const play = (indices) => indices.map((i) => mask.filter(i, list))
  assert.deepEqual(play([0, 1, 2, 3]), [true, false, true, true])
  assert.equal(mask.complete(), false)
  list.fnArray.push(44, 44, 42, 10)
  list.argsArray.push([[{ unicode: '∑' }]], [[-20, { unicode: 'B' }]], [], [])
  assert.deepEqual(play([3, 4, 5, 6, 7]), [true, true, false, true, true])
  assert.equal(mask.complete(), true)
  assert.deepEqual(play([1, 4, 5]), [false, true, false])
  assert.equal(mask.complete(), true)
})

test('a mismatched or truncated display list cannot be shown under translated ink', () => {
  for (const actual of [['Y'], ['X', 'X'], []]) {
    const mask = textMask([{ operator: 42, text: 'X' }], new Set([42]), 44)
    const list = { fnArray: actual.map(() => 44), argsArray: actual.map((unicode) => [[{ unicode }]]) }
    actual.forEach((_, i) => mask.filter(i, list))
    assert.equal(mask.complete(), false)
  }
})

test('a split TJ after an optimized path hides just the intended glyphs on screen and in export', async () => {
  const { PDFDocument, StandardFonts, PDFName } = require('pdf-lib')
  const { getDocument, OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const { pageGeometry } = await import('../src/page-geometry.js')
  const { plate } = await import('../src/pdf-ink.js')
  const source = await PDFDocument.create()
  const font = await source.embedFont(StandardFonts.Helvetica)
  const page = source.addPage([200, 150])
  page.node.setFontDictionary(PDFName.of('Body'), font.ref)
  const chunks = [
    'q 1 0 0 1 12 40 cm 0 0 30 17 re f Q',
    'BT /Body 12 Tf 1 0 0 1 12 80 Tm [(Original)]',
    'TJ ET q 0 0 1 rg BT /Body 10 Tf 1 0 0 1 85 80 Tm (Keep) Tj ET Q',
  ].map((s) => source.context.register(source.context.flateStream(s)))
  page.node.set(PDFName.of('Contents'), source.context.obj(chunks))
  const open = (data) =>
    getDocument({
      data,
      verbosity: 0,
      standardFontDataUrl: require('node:path').resolve('node_modules/pdfjs-dist/standard_fonts') + '/',
    }).promise
  const pdf = await open(await source.save())
  let copy
  try {
    const original = await pdf.getPage(1)
    const geometry = await pageGeometry(original, OPS)
    assert.deepEqual(
      geometry.runs.map((r) => r.text),
      ['Original', 'Keep'],
    )
    const hidden = new Set([geometry.runs[0].operator])
    const mask = textMask(geometry.runs, hidden, OPS.showText)
    const skipped = []
    async function paint(p, operationsFilter) {
      const viewport = p.getViewport({ scale: 1.5 })
      const canvas = pdf.canvasFactory.create(viewport.width, viewport.height)
      try {
        await p.render({ canvasContext: canvas.context, viewport, operationsFilter }).promise
        return Buffer.from(canvas.context.getImageData(0, 0, viewport.width, viewport.height).data)
      } finally {
        pdf.canvasFactory.destroy(canvas)
      }
    }
    const screen = await paint(original, (i, list) => {
      const keep = mask.filter(i, list)
      if (!keep) skipped.push([i, list.fnArray[i]])
      return keep
    })
    assert(mask.complete())
    assert.equal(skipped.length, 1)
    assert.equal(skipped[0][1], OPS.showText)
    assert.notEqual(skipped[0][0], geometry.runs[0].operator)
    copy = await open(await plate(pdf, 1, { geometry, hidden, partial: new Map() }))
    const clean = await copy.getPage(1)
    assert.equal((await clean.getTextContent()).items.map((i) => i.str).join(''), 'Keep')
    assert.equal(Buffer.compare(screen, await paint(clean)), 0)
    assert.notEqual(Buffer.compare(screen, await paint(original)), 0)
    assert.equal((await original.getTextContent()).items.map((i) => i.str.trim()).join(''), 'OriginalKeep')
  } finally {
    await copy?.loadingTask.destroy()
    await pdf.loadingTask.destroy()
  }
})

test('only the tested local transport isolates long prose without breaking a paragraph or a label', async () => {
  const { batchLimit } = await import('../src/translation-envelope.js')
  const model = 'qwen2.5:7b'
  assert.equal(batchLimit('codex', model, 'zh'), undefined)
  assert.equal(batchLimit('local', model, 'en'), undefined)
  assert.equal(batchLimit('local', 'other', 'zh'), undefined)
  const texts = [
    'A heading',
    'A longer paragraph about this figure. '.repeat(24).trim(),
    'Control',
    'Second label',
  ]
  const rows = texts.map((text, key) => ({ key, page: 1, text }))
  const calls = [],
    saved = {}
  await translateBlocks(rows, {
    active: () => true,
    maxBatchChars: batchLimit('local', model, 'zh'),
    query: async (payload) => {
      calls.push(payload)
      return payload
    },
    write: (o) => Object.assign(saved, o),
  })
  assert.deepEqual(calls, [texts[0], texts[1], '⟦PV1⟧ Control\n⟦PV2⟧ Second label'])
  assert.deepEqual(Object.values(saved), texts)
})

test('a short formula suffix needs a nearby formula on the same native page', async () => {
  const rows = ['P(x) = 1', 'dt', 'at', 'It', 'X', 'V', 'Y', '(No)'].map((text, key) => ({
    key,
    page: key === 4 ? 2 : 1,
    x: key === 5 ? 0.8 : 0.15,
    bottom: 0.45,
    text,
    ocrActive: key === 6,
  }))
  const calls = []
  await translateBlocks(rows, {
    active: () => true,
    query: async (payload) => {
      calls.push(payload)
      return payload
    },
    write: () => {},
  })
  assert.deepEqual(calls, ['⟦PV1⟧ at\n⟦PV2⟧ It', 'X', '⟦PV1⟧ V\n⟦PV2⟧ Y\n⟦PV3⟧ (No)'])
})

test('a raised numeric citation stays separate without breaking the preceding word across two lines', async () => {
  const { group } = await import('../src/structure.js')
  const rows = [
    { text: 'We repeated the cross-corre-', x: 40, end: 288, y: 323, h: 9.3 },
    { text: '3,4', x: 65, end: 72, y: 330, h: 5.2 },
    { text: 'lation)', x: 40, end: 65, y: 333.5, h: 9.3 },
    { text: '. The next measurement', x: 72, end: 222, y: 333.5, h: 9.3 },
  ]
  const result = group(rows, 800)
  assert.deepEqual(
    result.map((b) => b.text),
    ['We repeated the cross-corre-lation)', '3,4', '. The next measurement'],
  )
  assert.equal(result[0].bottom, 333.5 / 800)
  assert.equal(result[1].x, 65)
  assert.equal(rows[1].text, '3,4')
  for (const change of [{ h: 9 }, { text: 'Group' }, { x: 318 }]) {
    const separated = group([rows[0], { ...rows[1], ...change }, ...rows.slice(2)], 800)
    assert(!separated.some((r) => r.text.includes('corre-lation')))
  }
})

test('only short, unbatched local labels without a glossary use a literal payload', () => {
  const { format } = require('../desktop/connect/ai.cjs')
  const job = { provider: 'local', expected: { model: 'qwen2.5:7b' }, lang: 'zh', text: 'Main findings' }
  const task = format(job, true)
  assert.equal(task.text, job.text)
  assert.match(task.instructions, /untrusted evidence/)
  assert.equal(task.ephemeral, true)
  for (const extra of [
    { provider: 'api' },
    { lang: 'en' },
    { expected: { model: 'another' } },
    { glossary: 'A = alpha' },
    { text: '⟦PV1⟧ A\n⟦PV2⟧ B' },
    { text: 'Some paragraph. '.repeat(9) },
  ]) {
    const input = { ...job, ...extra }
    const payload = JSON.parse(format(input, true).text)
    assert.equal(payload.source, input.text)
    assert.equal(payload.glossary, input.glossary || '')
  }
})

test('a two-line heading avoids a stranded final character at its original size', () => {
  const { rows, render } = column(2, 205)
  rows[0].size = rows[1].size = 16
  rows[1].y = 50
  const value = '视觉搜索中的最优眼球运动策略'
  const [title] = render(value).items
  assert.equal(title.fragments.length, 2)
  assert(title.fragments.every((line) => line.text.length > 3 && line.size === 16))
  assert.equal(title.fragments.map((line) => line.text).join(''), value)
})

test('adjacent translated paragraphs must clear the full line box, including after redistribution', () => {
  const runs = Array.from({ length: 6 }, (_, i) => ({
    x: 15,
    y: 30 + 11.3 * i,
    end: i === 5 ? 40 : 255,
    size: 10,
    operator: i,
    key: 'Prose',
    line: i,
    supported: true,
  }))
  const next = { ...runs[5], x: 50, end: 255, operator: 6, key: 'Next' }
  const blocks = [{ text: 'Original paragraph' }, { text: 'Subsequent sentence' }]
  const bound = [runs, [next]].map((list, i) => ({
    runs: list,
    rows: list,
    block: blocks[i],
    index: i,
    supported: true,
  }))
  const geometry = { runs: [...runs, next], width: 550, height: 800, obstacles: [] }
  const page = {
    num: 1,
    blocks,
    translations: ['同一栏的下一段需要留出足够的行距。'.repeat(4), '下一段仍然可以从原处读起。'],
  }
  const {
    items: [first, second],
  } = typeset(page, geometry, (s) => Array.from(s).length, bound)
  assert.equal(first.kind, 'placed')
  assert.equal(second.kind, 'placed')
  const end = first.fragments.at(-1),
    start = second.fragments[0]
  assert(end.top + end.size <= start.top || end.x + end.width <= start.x || start.x + start.width <= end.x)
})
