const test = require('node:test'),
  assert = require('node:assert/strict')
const items = [
  { page: 1, key: 'a', text: 'Both groups rose by 12%.' },
  { page: 1, key: 'b', text: 'The single change had no effect.' },
  { page: 1, key: 'c', text: 'D = P - A' },
  { page: 2, key: 'd', text: '31.2' },
]
test('lost delimiters split recursively, math and digits preserved', async () => {
  const { translateBlocks } = await import('../src/translator.js')
  const calls = [],
    out = {}
  await translateBlocks(items, {
    query: async (s) => {
      calls.push(s)
      return s.includes('⟦') ? 'broken' : s.startsWith('Both') ? '两组均上升了 12%。' : '单项变更没有效果。'
    },
    write: (v) => Object.assign(out, v),
    active: () => true,
  })
  assert.deepEqual(out, { a: '两组均上升了 12%。', b: '单项变更没有效果。', c: 'D = P - A', d: '31.2' })
  assert.equal(calls.length, 3)
})
test('a number difference never rewrites, flags or retries a translation', async () => {
  const { translateBlocks, checkPassage } = await import('../src/translator.js')
  const values = []
  const answer = '两组均变化了 -12%。'
  await translateBlocks(items.slice(0, 1), {
    query: async () => answer,
    active: () => true,
    onIssue: () => assert.fail(),
    write: (value) => values.push(value),
  })
  assert.deepEqual(values, [{ a: answer }])
  // Offline fidelity audits remain independent of acceptance in the reader.
  assert.equal(checkPassage(items[0].text, answer).issue, 'number')
})
test('cancelled request cannot overwrite a later version', async () => {
  let live = true
  const { translateBlocks } = await import('../src/translator.js')
  await translateBlocks(items.slice(0, 2), {
    query: async (s) => {
      live = false
      return s
    },
    active: () => live,
    write: () => assert.fail(),
  })
})
test('running titles keep the wording returned for each page', async () => {
  const { translateBlocks } = await import('../src/translator.js')
  const data = [1, 2, 3].map((page) => ({
    page,
    key: String(page),
    text: 'FIELD NOTE 0' + page,
    y: page === 3 ? 0.4 : 0.04,
  }))
  const out = {}
  await translateBlocks(data, {
    active: () => true,
    query: async (text) => text.replace('FIELD NOTE', text.endsWith('01') ? '札记' : '研究笔记'),
    write: (v) => Object.assign(out, v),
  })
  assert.deepEqual(out, { 1: '札记 01', 2: '研究笔记 02', 3: '研究笔记 03' })
})
test('repeated aligned columns stay together, never mixing pages or missing cells', async () => {
  const { readingGroups } = await import('../src/table.js')
  const cells = Array.from({ length: 18 }, (_, i) => ({
    x: 0.1 + (i % 6) * 0.13,
    y: 0.5 + Math.floor(i / 6) * 0.03,
    text: String(i),
    page: 1,
  }))
  const groups = readingGroups(cells)
  assert.equal(groups.length, 1)
  assert.equal(groups[0].cols, 6)
  assert.deepEqual(groups[0].cells, cells)
  assert.equal(readingGroups(cells.slice(0, 6)).length, 6)
  const broken = cells.filter((_, i) => i !== 10)
  assert(!readingGroups(broken).some((g) => g.cells))
  cells.slice(6).forEach((b) => (b.page = 2))
  assert.equal(readingGroups(cells).at(-1).cells.length, 12)
})
test('export refuses to invent coordinates for tables or equations and rejects empty cells', async () => {
  const { dual } = await import('../src/export.js')
  const { PDFDocument } = require('pdf-lib')
  const d = await PDFDocument.create()
  d.addPage().drawText('Sample')
  const raw = await d.save()
  const blocks = ['Route', 'Trial 1', 'Mean', 'A', '12', '12', 'B', '6', '6'].map((text, i) => ({
    text,
    x: 0.1 + (i % 3) * 0.3,
    y: 0.38 + Math.floor(i / 3) * 0.04,
  }))
  blocks.push(
    { text: 'D = P - A', x: 0.2, y: 0.63, bottom: 0.65 },
    { text: '(1)', x: 0.79, y: 0.638, bottom: 0.652 },
  )
  const pages = [{ num: 1, blocks, translations: blocks.map((b) => b.text) }]
  await assert.rejects(
    dual(raw, pages, () => assert.fail('must not print detached text')),
    /Cannot place/,
  )
  for (const i of [4, 9, 10]) {
    const before = pages[0].translations[i]
    pages[0].translations[i] = ' '
    await assert.rejects(
      dual(raw, pages, () => assert.fail('partial export')),
      /Incomplete/,
    )
    pages[0].translations[i] = before
  }
})
test('diagram key requires repeated arrowhead geometry and an adjacent caption, never math alone', async () => {
  const { figureKeys } = await import('../src/table.js')
  const row = (y, text) => [
    { y, x: 0.1, text },
    { y: y + 0.01, x: 0.5, text: '>' },
    { y: y + 0.01, x: 0.7, text: '>' },
  ]
  const blocks = [...row(0.1, 'Baseline'), ...row(0.2, 'After'), { y: 0.3, x: 0.1, text: 'Fig. 1. Method' }]
  assert.deepEqual(figureKeys(blocks).get(0), { rows: [0, 3], end: 6 })
  assert.equal(figureKeys(blocks.slice(3)).size, 0)
  assert.equal(figureKeys(blocks.slice(0, -1)).size, 0)
  blocks[0].page = 1
  assert.equal(figureKeys(blocks).size, 0)
})
test('local PDF print fixes radical lookalikes only with unique ActualText evidence', async () => {
  const { PDFDocument, PDFName, decodePDFRawStream } = require('pdf-lib')
  const { mapPrintedHan } = await import('../src/print-text.js')
  const name = PDFName.of
  for (const conflict of [false, true]) {
    const doc = await PDFDocument.create()
    const p = doc.addPage()
    const font = doc.context.obj({
      Type: 'Font',
      Subtype: 'Type3',
      ToUnicode: doc.context.register(
        doc.context.flateStream(
          '1 begincodespacerange\n<00> <FF>\nendcodespacerange\n1 beginbfchar\n<12> <2ED4>\nendbfchar',
        ),
      ),
    })
    p.node.set(name('Resources'), doc.context.obj({ Font: { F1: font } }))
    p.node.set(
      name('Contents'),
      doc.context.register(
        doc.context.flateStream(
          'BT /F1 12 Tf /Span<</ActualText <FEFF95E8> >> BDC <12> Tj EMC ' +
            (conflict ? '<12> Tj ' : '') +
            'ET',
        ),
      ),
    )
    assert.equal(mapPrintedHan(doc), conflict ? 0 : 1)
    const text = new TextDecoder().decode(decodePDFRawStream(font.lookup(name('ToUnicode'))).decode())
    assert(text.includes(conflict ? '<12> <2ED4>' : '<12> <95E8>'))
    assert.equal(mapPrintedHan(doc), 0)
  }
})
test('unreadable and missing pages cannot be exported as complete translations', async () => {
  const { dual } = await import('../src/export.js')
  const { PDFDocument } = require('pdf-lib')
  const d = await PDFDocument.create()
  d.addPage().drawText('One')
  d.addPage()
  const source = await d.save(),
    one = { num: 1, blocks: [{ text: 'One' }], translations: ['一'] }
  const blank = { num: 2, blocks: [], translations: [] }
  const print = () => assert.fail('No partial print')
  await assert.rejects(dual(source, [one, one], print), /Incomplete/)
  await assert.rejects(dual(source, [one, blank], print), /OCR/)
  await assert.rejects(
    dual(source, [one, blank], print, () => {}, { allowUntranslated: true }),
    /Cannot place/,
  )
  await assert.rejects(
    dual(source, [{ ...blank, num: 1 }, blank], print, () => {}, { allowUntranslated: true }),
    /OCR/,
  )
})
test('mapped page sequence preserves empty originals and flags an authorized untranslated page', async () => {
  const { dual } = await import('../src/export.js')
  const { PDFDocument } = require('pdf-lib')
  const d = await PDFDocument.create()
  d.addPage().drawText('32')
  d.addPage()
  const source = await d.save()
  const rows = [
    { num: 1, blocks: [{ text: '32' }], translations: ['32'] },
    { num: 2, blocks: [], translations: [] },
  ]
  let edition
  const result = await dual(
    source,
    rows,
    () => source,
    (key, stats) => {
      edition = [key, stats]
    },
    {
      pdf: {
        getPage() {
          throw Error('Unknown glyphs')
        },
      },
      ops: {},
      measure: () => 4,
      allowUntranslated: true,
    },
  )
  const output = await PDFDocument.load(result)
  assert.equal(output.getPageCount(), 2)
  assert.equal(edition[0], 'annotated')
  assert.equal(edition[1].sourceOnly, 2)
  assert.equal(output.getPage(1).getWidth(), d.getPage(1).getWidth() * 2 + 1)
})
