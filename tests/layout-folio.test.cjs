const test = require('node:test')
const strict = require('node:assert/strict')
const { PDFDocument, PDFName, decodePDFRawStream } = require('pdf-lib')
const field = PDFName.of
const decode = (s) => new TextDecoder().decode(decodePDFRawStream(s).decode())

test('recurring justified lines with a narrow gutter are never interleaved or joined across columns', async () => {
  const { structure } = await import('../src/structure.js')
  const line = (str, x, y, width = 218) => ({ str, width, height: 11, transform: [11, 0, 0, 11, x, 800 - y] })
  const source = []
  for (let i = 0; i < 9; i++)
    source.push(
      line('Left column sentence ' + i, 72, 90 + i * 13),
      line('Right column sentence ' + i, 307, 90 + i * 13),
    )
  const blocks = structure(source, 595, 800)
  strict.equal(blocks.length, 2)
  strict(blocks[0].text.includes('Left column sentence 8'))
  strict(!blocks[0].text.includes('Right'))
  strict.equal(blocks[1].text.split('Right').length - 1, 9)
  const single = structure([line('about', 72, 40, 28), line('paired data', 102, 40, 65)], 595, 800)
  strict.equal(single.length, 1)
})
test('priority follows the reader, exact repeated groups can share work, and all target keys persist', async () => {
  const { translateBlocks } = await import('../src/translator.js')
  const items = ['one', 'two', 'three', 'one'].map((text, i) => ({
    text,
    page: i + 1,
    key: 'en-' + i,
    bottom: 0.65,
  }))
  let page = 2
  const out = {},
    calls = []
  await translateBlocks(items, {
    active: () => true,
    priority: () => ({ page, offset: 0.4 }),
    query: async (s) => {
      calls.push(s)
      page = 4
      return s.toUpperCase()
    },
    write: (x) => Object.assign(out, x),
  })
  strict.deepEqual(calls, ['two', 'one', 'three'])
  strict.equal(Object.keys(out).length, 4)
  strict.equal(out['en-0'], out['en-3'])
})
test('a superscript footnote stays bound to the preceding line even when painted above it', async () => {
  const { bindParagraphs } = await import('../src/page-geometry.js')
  const run = (key, x, y, size, i) => ({
    ordinal: i,
    operator: i,
    key,
    x,
    y,
    end: x + 20,
    size,
    supported: true,
  })
  const runs = [run('the', 40, 68, 10, 0), run('1', 60, 64, 7, 1), run('text', 66, 68, 10, 2)]
  const plan = bindParagraphs(
    { blocks: [{ x: 0.1, y: 0.145, bottom: 0.17, text: 'the 1 text' }] },
    { width: 400, height: 400, runs },
  )
  strict.equal(plan[0].runs.length, 3)
  strict.equal(plan[0].rows.length, 1)
})
async function standalone(raw) {
  const doc = await PDFDocument.create()
  const p = doc.addPage([600, 800])
  p.node.set(field('Contents'), doc.context.register(doc.context.flateStream(raw)))
  return PDFDocument.load(await doc.save())
}
test('surgical TJ edit keeps kerning and original numeric cells byte-for-byte', async () => {
  const { removeInk } = await import('../src/pdf-ink.js')
  const original = 'BT /F1 10 Tf [(Mask)10(ed)-250(Model)-3541(89.2)-3228(82.4)] TJ ET'
  const d = await standalone(original)
  const geometry = {
    runs: [
      {
        operator: 8,
        supported: true,
        advance: -12841,
        cells: [{ space: -3541, advance: -5500 }, { space: -3228, advance: -2500 }, { advance: -2300 }],
      },
    ],
  }
  const [copy] = await d.copyPages(d, [0])
  removeInk(copy, geometry, new Set([8]), new Map([[8, new Set([0])]]))
  strict.equal(decode(copy.node.Contents()), 'BT /F1 10 Tf [ -5500 -3541(89.2)-3228(82.4)] TJ ET')
  strict.equal(decode(d.getPage(0).node.Contents()), original)
  geometry.runs[0].cells[0].space = -2900
  strict.throws(
    () => removeInk(d.getPage(0), geometry, new Set([8]), new Map([[8, new Set([0])]])),
    /Uncertain/,
  )
  strict.equal(decode(d.getPage(0).node.Contents()), original)
})
test('CJK ActualText evidence in transformed form XObjects repairs nested Type0 maps', async () => {
  const { mapPrintedHan } = await import('../src/print-text.js')
  const d = await PDFDocument.create(),
    c = d.context,
    stream = (s, dict) => c.register(c.flateStream(s, dict))
  const text = '1 begincodespacerange <0000> <FFFF> endcodespacerange 1 beginbfchar <0436> <2F26> endbfchar'
  const font = c.register(
    c.obj({ Type: 'Font', Subtype: 'Type0', Encoding: 'Identity-H', ToUnicode: stream(text) }),
  )
  const child = stream('BT /F17 10 Tf /Span<</ActualText <FEFF5B50> >> BDC <0436> Tj EMC ET', {
    Type: 'XObject',
    Subtype: 'Form',
    Resources: { Font: { F17: font } },
  })
  const page = d.addPage()
  page.node.set(field('Resources'), c.obj({ XObject: { Folio: child } }))
  page.node.set(field('Contents'), stream('/Folio Do'))
  const loaded = await PDFDocument.load(await d.save())
  strict.equal(mapPrintedHan(loaded), 1)
  strict.equal(decode(loaded.context.lookup(font).lookup(field('ToUnicode'))), text.replace('2F26', '5B50'))
})
test('overflow is identified as an explicit translation note and never painted over art', async () => {
  const { typeset } = await import('../src/typeset.js')
  const run = {
    ordinal: 0,
    line: 0,
    x: 10,
    end: 35,
    y: 40,
    size: 10,
    key: 'row',
    operator: 8,
    supported: true,
  }
  const block = { x: 0.1, y: 0.3, bottom: 0.4, text: 'row' }
  const layout = typeset(
    { num: 1, blocks: [block], translations: ['very long text '.repeat(200)] },
    { width: 100, height: 100, runs: [run], obstacles: [] },
    (s) => s.length,
  )
  strict.equal(layout.hidden.size, 0)
  strict.equal(layout.notes.length, 1)
  strict.equal(layout.items[0].kind, 'note')
})
