const test = require('node:test')
const assert = require('node:assert/strict')
const { PDFDocument, PDFName } = require('pdf-lib')
const { bindParagraphs, textMask } = require('../src/page-geometry.js')
const { typeset } = require('../src/typeset.js')
const { removeInk } = require('../src/pdf-ink.js')

function label(text, x, y, index, size = 10, width = 20) {
  return {
    text,
    key: text,
    x,
    y,
    size,
    end: x + width,
    line: index,
    ordinal: index,
    operator: index,
    supported: true,
  }
}
function data(runs) {
  const blocks = runs.map(({ text, x, y, size }) => ({
    text,
    x: x / 100,
    y: (y - size) / 100,
    bottom: y / 100,
  }))
  return { page: { num: 1, blocks }, geometry: { width: 100, height: 100, runs, obstacles: [] } }
}
test('an exact label at a later anchor cannot override an earlier split match', () => {
  const { page, geometry } = data([label('A', 10, 30, 0), label('B', 30, 30, 1), label('AB', 10, 30, 2)])
  const block = page.blocks[2]
  page.blocks = [block, block, block]
  const bindings = bindParagraphs(page, geometry)
  assert.deepEqual(
    bindings.map((b) => b.runs.map((r) => r.operator)),
    [[0, 1], [2], []],
  )
})
test('minimum-size cells can still use the compression allowance, then fall back to a note', () => {
  const { page, geometry } = data([label('A', 10, 25, 0, 7, 24), label('B', 10, 75, 1, 7, 24)])
  page.translations = ['组别对照', '第二组数据']
  const layout = typeset(page, geometry, (s) => s.length)
  const [line] = layout.items[0].fragments
  assert.equal(line.size, 7)
  assert.ok(line.compress < 1 && line.compress > 0.95)
  assert.equal(layout.notes[0].index, 1)
  assert.deepEqual([...layout.hidden], [0])
})
test('moving back up the page rechecks previously cleared translation ink', () => {
  const { page, geometry } = data([label('A', 10, 24, 0), label('B', 10, 84, 1), label('C', 10, 33, 2)])
  page.translations = ['甲乙', '丙丁', '戊己']
  const layout = typeset(page, geometry, (s) => s.length)
  // One point of overlap may be noise in source glyph metrics. It cannot
  // be ignored for the newly typeset lines at baselines 24 and 33.
  assert.deepEqual(
    layout.items.map((item) => item.kind),
    ['placed', 'placed', 'note'],
  )
  assert.deepEqual([...layout.hidden], [0, 1])
})
test('a ligature and a surrogate pair must both match before hiding the entire run', () => {
  const glyphs = [{ unicode: 'ffi' }, -20, { unicode: '𝛼' }, { unicode: '' }, { unicode: '末' }]
  for (const text of ['ffi𝛼末', 'ffi𝛼', 'ffi𝛼末尾', 'ffi𝛽末']) {
    const mask = textMask([{ operator: 9, text }], new Set([9]), 44)
    const keep = mask.filter(0, { fnArray: [44], argsArray: [[glyphs]] })
    assert.equal(mask.complete(), text === 'ffi𝛼末')
    assert.equal(keep, !mask.complete())
  }
})
test('PDF spaces and high bytes retain their offsets next to operators and escaped delimiters', async () => {
  const doc = await PDFDocument.create()
  const page = doc.addPage()
  const prefix = 'BT\t/F1\x0012\fTf% (comment) Tj\r\n(\x80\xff\\(text\\)) Tj\n'
  const source = prefix + '[(replace)\t-2048<3341>]TJ ET'
  page.node.set(PDFName.of('Contents'), doc.context.stream(Buffer.from(source, 'latin1')))
  const runs = [
    { operator: 0 },
    {
      operator: 1,
      supported: true,
      advance: -7000,
      cells: [{ space: -2048, advance: -2000 }, { advance: -3000 }],
    },
  ]
  removeInk(page, { runs }, new Set([1]), new Map([[1, [0]]]), { embedding: true })
  assert.equal(
    Buffer.from(page.node.Contents().getContents()).toString('latin1'),
    prefix + '[ -2000 -2048<3341>]TJ ET',
  )
})
test('an unmarked glyph stays unresolved in its own font without blocking another subset', async () => {
  const { mapPrintedHan } = require('../src/print-text.js')
  const { decodePDFRawStream } = require('pdf-lib')
  const doc = await PDFDocument.create()
  const key = PDFName.of
  const source =
    '1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n1 beginbfchar\n<03e3> <2F00>\nendbfchar'
  const { context } = doc
  const face = () =>
    context.obj({
      Type: 'Font',
      Subtype: 'Type0',
      Encoding: 'Identity-H',
      ToUnicode: context.register(context.flateStream(source)),
    })
  const one = face(),
    two = face()
  const page = doc.addPage()
  page.node.setFontDictionary(key('F1'), context.register(one))
  page.node.setFontDictionary(key('F2'), context.register(two))
  const marked = '/Span<</ActualText <FEFF4E00>>> BDC <03E3> Tj EMC'
  const content = 'BT /F1 12 Tf <aa0003e3> Tj ' + marked + ' ' + marked + ' /F2 12 Tf ' + marked + ' ET'
  page.node.set(key('Contents'), context.register(context.flateStream(content)))
  const read = (font) =>
    new TextDecoder().decode(decodePDFRawStream(font.lookup(key('ToUnicode'))).decode())
  assert.equal(mapPrintedHan(doc), 1)
  assert.equal(read(one), source)
  assert.equal(read(two), source.replace('2F00', '4E00'))
})
