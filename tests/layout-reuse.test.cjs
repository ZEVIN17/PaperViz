const test = require('node:test')
const assert = require('node:assert/strict')
const { PDFDocument, PDFName, PDFArray, decodePDFRawStream } = require('pdf-lib')
const { removeInk, plate } = require('../src/pdf-ink.js')
const name = PDFName.of
const decode = (s) => new TextDecoder().decode(decodePDFRawStream(s).decode())

async function fixture(text) {
  const source = await PDFDocument.create()
  const context = source.context
  const stream = (raw, dictionary) => context.register(context.flateStream(raw, dictionary))
  const form = { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 110, 100] }
  const child = stream('BT (' + text + ') Tj ET', form)
  const parent = stream('/Nested Do', { ...form, Resources: { XObject: { Nested: child } } })
  const resources = context.register(context.obj({ XObject: { Outer: parent } }))
  for (const word of ['One', 'Two']) {
    const { node } = source.addPage([120, 120])
    node.set(name('Resources'), resources)
    node.set(name('Contents'), stream('/Outer Do BT (' + word + ') Tj ET'))
  }
  return source.save()
}

function ink(page) {
  const outer = page.node.Resources().lookup(name('XObject')).lookup(name('Outer'))
  const nested = outer.dict.lookup(name('Resources')).lookup(name('XObject')).lookup(name('Nested'))
  const streams = page.node.Contents()
  const body =
    streams instanceof PDFArray
      ? streams
          .asArray()
          .map((ref) => decode(page.doc.context.lookup(ref)))
          .join('')
      : decode(streams)
  return [decode(nested), body]
}

const geometry = {
  runs: [1, 2].map((operator) => ({ operator, advance: -500 * operator, supported: true })),
}
const hide = (i) => ({ geometry, hidden: new Set([i]), partial: new Map() })

test('rewriting a nested form never changes ink shared by another page', async () => {
  const doc = await PDFDocument.load(await fixture('Shared'))
  const [first, second] = doc.getPages()
  const before = ink(second)
  removeInk(first, geometry, hide(1).hidden)
  assert.deepEqual(ink(first), ['BT [-500] TJ ET', '/Outer Do BT (One) Tj ET'])
  assert.deepEqual(ink(second), before)
  const saved = await PDFDocument.load(await doc.save())
  assert.deepEqual(ink(saved.getPage(1)), before)
  assert.deepEqual(ink(saved.getPage(0)), ink(first))
})

test('a failed source read can be retried and transferred plates stay isolated by PDF, page and mask', async () => {
  const data = await fixture('Shared')
  let reads = 0
  const pdf = {
    getData: async () => {
      if (!reads++) throw Error('temporarily unavailable')
      return data
    },
  }
  await assert.rejects(plate(pdf, 1, hide(1)), /temporarily unavailable/)
  const [a, b] = await Promise.all([plate(pdf, 1, hide(1)), plate(pdf, 1, hide(1))])
  structuredClone(a, { transfer: [a.buffer] })
  const read = async (bytes) => ink((await PDFDocument.load(bytes)).getPage(0))
  assert.deepEqual(await read(b), ['BT [-500] TJ ET', '/Outer Do BT (One) Tj ET'])
  b.fill(0)
  assert.deepEqual(await read(await plate(pdf, 1, hide(1))), [
    'BT [-500] TJ ET',
    '/Outer Do BT (One) Tj ET',
  ])
  assert.deepEqual(await read(await plate(pdf, 1, hide(2))), [
    'BT (Shared) Tj ET',
    '/Outer Do BT [-1000] TJ ET',
  ])
  assert.deepEqual(await read(await plate(pdf, 2, hide(1))), [
    'BT [-500] TJ ET',
    '/Outer Do BT (Two) Tj ET',
  ])
  assert.equal(reads, 2)
  const other = { getData: () => fixture('Different') }
  assert.deepEqual(await read(await plate(other, 1, hide(2))), [
    'BT (Different) Tj ET',
    '/Outer Do BT [-1000] TJ ET',
  ])
})

test('a table cell mask is part of the cached plate even if the operator set is unchanged', async () => {
  const doc = await PDFDocument.create()
  const page = doc.addPage([100, 100])
  const stream = doc.context.flateStream('BT [(Experiment)-2048(92.4)] TJ ET')
  page.node.set(name('Contents'), doc.context.register(stream))
  const bytes = await doc.save()
  const pdf = { getData: async () => bytes }
  const geometry = {
    runs: [
      {
        operator: 1,
        supported: true,
        advance: -12048,
        cells: [{ space: -2048, advance: -6000 }, { advance: -4000 }],
      },
    ],
  }
  async function read(cell) {
    const layout = { geometry, hidden: new Set([1]), partial: new Map([[1, new Set([cell])]]) }
    const copy = await PDFDocument.load(await plate(pdf, 1, layout))
    return decode(copy.getPage(0).node.Contents())
  }
  assert.equal(await read(0), 'BT [ -6000 -2048(92.4)] TJ ET')
  assert.equal(await read(1), 'BT [(Experiment)-2048 -4000 ] TJ ET')
  assert.equal(await read(0), 'BT [ -6000 -2048(92.4)] TJ ET')
})

test('font widths stay separate across font changes, zero-width glyphs and cache eviction', () => {
  const { typography } = require('../src/typeset.js')
  const calls = []
  const ctx = {
    measureText(t) {
      calls.push([this.font, t])
      return { width: t === '\u200b' ? 0 : this.font.includes('600') ? 88 : 67 }
    },
  }
  const previous = globalThis.document
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) }
  try {
    const measure = typography()
    const style = { family: 'serif', bold: false }
    assert.equal(measure('A', style), 0.67)
    style.bold = true
    assert.equal(measure('A', style), 0.88)
    assert.equal(measure('\u200b', style), 0)
    assert.equal(measure('\u200b', style), 0)
    style.bold = false
    assert.equal(measure('A', style), 0.67)
    assert.equal(measure('B', style), 0.67)
    assert.equal(calls.length, 4)
    for (let n = 0; n < 24000; n++) measure(String(n), style)
    assert.equal(measure('A', style), 0.67)
    assert.equal(calls.length, 24005)
  } finally {
    if (previous) globalThis.document = previous
    else delete globalThis.document
  }
})
