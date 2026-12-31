const test = require('node:test')
const assert = require('node:assert/strict')
const { PDFDocument, PDFName, decodePDFRawStream } = require('pdf-lib')
const key = PDFName.of
const printMap = async (doc) => (await import('../src/print-text.js')).mapPrintedHan(doc)
const decode = (stream) => new TextDecoder().decode(decodePDFRawStream(stream).decode())
const marked = (cid, han) =>
  '/Span<</ActualText <FEFF' + han + '> >> BDC\n14.6599884 0 Td <' + cid + '> Tj\nEMC'
const show = (s) => 'BT /F16 14.6599884 Tf\n' + s + '\nET'
const cmap = (digits = 4) =>
  [
    'begincmap',
    '1 begincodespacerange',
    '<' + '0'.repeat(digits) + '> <' + 'F'.repeat(digits) + '>',
    'endcodespacerange',
    '3 beginbfchar',
    '<0436> <2F26>',
    '<03E3> <2F00>',
    '<0637> <53E5>',
    'endbfchar',
    '1 beginbfrange',
    '<0014> <0017> <0031>',
    'endbfrange',
    'endcmap',
  ].join('\n')

async function fixture(contents, { encoding = 'Identity-H', type = 'Type0', map = cmap() } = {}) {
  const doc = await PDFDocument.create()
  const stream = (s) => doc.context.register(doc.context.flateStream(s))
  const face = doc.context.obj({
    Type: 'Font',
    Subtype: type,
    BaseFont: 'FAAAAA+STSongti-SC-Regular',
    Encoding: encoding,
    ToUnicode: stream(map),
  })
  const font = doc.context.register(face)
  for (const content of contents) {
    const page = doc.addPage()
    page.node.set(key('Resources'), doc.context.obj({ Font: { F16: font } }))
    page.node.set(key('Contents'), stream(content))
  }
  const encoded = await doc.save()
  const loaded = await PDFDocument.load(encoded)
  return {
    doc: loaded,
    unicode: () => decode(loaded.context.lookup(font).lookup(key('ToUnicode'))),
    content: () => loaded.getPages().map((p) => decode(p.node.Contents())),
  }
}

test('Songti Identity-H updates exact two-byte codes across pages, retaining all drawing commands', async () => {
  // Glyphs 0436 and 03E3 reproduce the observed Chromium Songti character maps.
  const samples = [
    show('<0637> Tj\n' + marked('0436', '5B50') + '\n' + marked('03E3', '4E00')),
    show(marked('0436', '5B50') + '\n' + marked('0637', '53EF')),
  ]
  const { doc, unicode, content } = await fixture(samples)
  assert.equal(await printMap(doc), 2)
  assert.equal(unicode(), cmap().replace('2F26', '5B50').replace('2F00', '4E00'))
  assert.deepEqual(content(), samples)
  assert.equal(await printMap(doc), 0)
})

test('an unmarked or conflicting reuse blocks only that character, even on another page', async () => {
  for (const use of ['<0436> Tj', marked('0436', '5927'), '<06370436> Tj']) {
    const { doc, unicode } = await fixture([
      show(marked('0436', '5B50') + '\n' + marked('03E3', '4E00')),
      show(use),
    ])
    assert.equal(await printMap(doc), 1)
    assert.equal(unicode(), cmap().replace('2F00', '4E00'))
  }
})

test('never guess an encoding or infer a character from a similar glyph', async () => {
  for (const options of [
    { encoding: 'Identity-V' },
    { encoding: 'UniGB-UCS2-H' },
    { type: 'Type3' },
    { map: cmap(2) },
    { map: cmap().replace('1 begincodespacerange', '2 begincodespacerange') },
  ]) {
    const { doc, unicode } = await fixture([show(marked('0436', '5B50'))], options)
    const original = unicode()
    assert.equal(await printMap(doc), 0)
    assert.equal(unicode(), original)
  }
})

test('ambiguous text operators, malformed codes and non-Han ActualText never authorize replacement', async () => {
  for (const op of [
    marked('0436', '0041'),
    marked('0436', '5B504E00'),
    marked('043603E3', '5B50'),
    marked('0436', '5B50') + '\n<36> Tj',
    marked('0436', '5B50') + '\n[<0436> -30 <03E3>] TJ',
    marked('0436', '5B50') + '\n(escaped) Tj',
    '<0436> Tj',
  ]) {
    const { doc, unicode } = await fixture([show(op)])
    assert.equal(await printMap(doc), 0, op)
    assert.equal(unicode(), cmap())
  }
})

test('one-byte Type 3 still uses its own code space and no shared prefix', async () => {
  const map = '1 begincodespacerange\n<00> <FF>\nendcodespacerange\n1 beginbfchar\n<36> <2ed4>\nendbfchar'
  const { doc, unicode } = await fixture([show(marked('36', '95e8'))], { type: 'Type3', map })
  assert.equal(await printMap(doc), 1)
  assert.equal(unicode(), map.replace('2ed4', '95E8'))
})
