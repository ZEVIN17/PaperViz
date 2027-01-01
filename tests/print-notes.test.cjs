const test = require('node:test')
const assert = require('node:assert/strict')
const { PDFDocument } = require('pdf-lib')
const { dual } = require('../src/export.js')
const { setImmediate: step } = require('node:timers/promises')

async function generate(count, print, { active = () => true, repeat = 220 } = {}) {
  const doc = await PDFDocument.create()
  const rows = Array.from({ length: count }, (_, i) => {
    const page = doc.addPage([420, 610])
    page.drawText('Page ' + (i + 1))
    return {
      num: i + 1,
      ocrActive: true,
      blocks: [{ text: 'Trial ' + i + '.' }],
      translations: ['长译注中的词语与数值。'.repeat(repeat)],
    }
  })
  return dual(await doc.save(), rows, print, () => {}, {
    ops: {},
    pdf: {
      getPage() {
        throw Error('No text geometry')
      },
    },
    measure: () => 4,
    allowNoteEdition: true,
    active,
  })
}
async function printed(number, count = 1) {
  const doc = await PDFDocument.create()
  for (let i = 0; i < count; i++) doc.addPage([450 + number, 620])
  return doc.save()
}
test('only two notes print at a time and delayed earlier pages keep the correct order', async () => {
  let n = 0,
    active = 0,
    peak = 0
  const out = await generate(5, async () => {
    const num = ++n
    peak = Math.max(peak, ++active)
    if (num % 2) await step()
    const bytes = await printed(num)
    active--
    return bytes
  })
  assert.equal(n, 5)
  assert.equal(peak, 2)
  const pdf = await PDFDocument.load(out)
  assert.equal(pdf.getPageCount(), 10)
  assert.deepEqual(
    pdf
      .getPages()
      .slice(5)
      .map((p) => p.getWidth()),
    [451, 452, 453, 454, 455],
  )
})
test('a failed print waits for its sibling and starts no later batch', async () => {
  let n = 0,
    settled = false
  await assert.rejects(
    generate(5, async () => {
      if (++n === 1) throw Error('Printer failed')
      await step()
      settled = true
      return printed(n)
    }),
    /Printer failed/,
  )
  assert(settled)
  assert.equal(n, 2)
})
test('stopping the export during paired printing prevents any subsequent print or save', async () => {
  let n = 0,
    live = true
  await assert.rejects(
    generate(
      5,
      async () => {
        const num = ++n
        await step()
        live = false
        return printed(num)
      },
      { active: () => live },
    ),
    { name: 'AbortError' },
  )
  assert(n > 0 && n <= 2)
})
test('group overflow reprints each source separately and preserves its page links', async () => {
  let calls = 0
  const out = await generate(
    4,
    async (html) => {
      calls++
      if (html.includes('<section>')) return printed(0, 5)
      const num = Number(html.match(/PaperViz · p\. (\d+)/)[1])
      return printed(num)
    },
    { repeat: 1 },
  )
  assert.equal(calls, 5)
  const pdf = await PDFDocument.load(out)
  assert.deepEqual(
    pdf
      .getPages()
      .slice(4)
      .map((p) => p.getWidth()),
    [451, 452, 453, 454],
  )
  assert(pdf.getPages().every((p) => p.node.Annots().size() === 1))
})
