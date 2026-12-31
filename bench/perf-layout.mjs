// node bench/perf-layout.mjs <frozen-root> [--papers]
// In-memory A/B of dual() and the vector rewrite used on zoom. Reopen
// every sheet to compare text, positions and pixels. Fixed ASCII printer
// substitutes only for the Electron print dialog. No network or model.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { structure } from '../src/structure.js'
import { pageGeometry } from '../src/page-geometry.js'

const baseline = process.argv[2]
assert(
  baseline && !baseline.startsWith('--'),
  'Provide a frozen project root including src and dependencies',
)
async function version(root) {
  const load = (file) => import(pathToFileURL(resolve(root, 'src', file + '.js')))
  return { ...(await load('export')), ...(await load('pdf-ink')), ...(await load('typeset')) }
}
const sides = [await version(baseline), await version('.')]
const open = (bytes) =>
  getDocument({
    data: new Uint8Array(bytes),
    verbosity: 0,
    standardFontDataUrl: resolve('node_modules/pdfjs-dist/standard_fonts') + '/',
  }).promise
const measure = (s) => s.length * 0.5
const hash = (s) => createHash('sha256').update(s).digest('hex')
async function tables() {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const pages = Array.from({ length: 32 }, () => doc.addPage([450, 600]))
  for (const [i, page] of pages.entries()) {
    page.node.setFontDictionary(PDFName.of('Data'), font.ref)
    const rows = Array.from(
      { length: 24 },
      (_, j) =>
        'BT /Data 12 Tf 1 0 0 1 40 ' +
        (550 - j * 20) +
        ' Tm [(Experiment ' +
        (i + 1) +
        '.' +
        j +
        ')-8000(' +
        (90 + j / 10).toFixed(1) +
        ')] TJ ET',
    )
    page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(rows.join('\n'))))
    page.node.addAnnot(
      doc.context.register(
        doc.context.obj({
          Type: 'Annot',
          Subtype: 'Link',
          Rect: [40, 540, 145, 565],
          Border: [0, 0, 0],
          Dest: [pages[(i + 1) % pages.length].ref, 'Fit'],
        }),
      ),
    )
  }
  return doc.save()
}
async function records(bytes, generated) {
  const pdf = await open(bytes)
  const pages = []
  let zoom
  try {
    for (let num = 1; num <= pdf.numPages; num++) {
      const p = await pdf.getPage(num)
      const g = await pageGeometry(p, OPS)
      const blocks = generated
        ? g.atoms.map((r) => ({
            text: r.text,
            x: r.x / g.width,
            y: (r.y - r.size) / g.height,
            bottom: r.y / g.height,
          }))
        : structure((await p.getTextContent()).items, g.width, g.height)
      const translations = blocks.map((b, j) =>
        (generated ? b.text.startsWith('Experiment') : b.text.length > 16) ? 'T' + num + '.' + j : b.text,
      )
      const page = { num, blocks, translations }
      // Keep the unchanged ink for unsupported spans. Both sides receive
      // the very same records, including every original block.
      const layout = sides[0].typeset(page, g, measure)
      assert.deepEqual(sides[1].typeset(page, g, measure), layout)
      for (const item of layout.notes) translations[item.index] = item.block.text
      if (!zoom && layout.requiresPlate) zoom = { num, layout }
      pages.push(page)
    }
  } finally {
    await pdf.loadingTask.destroy()
  }
  return { pages, zoom }
}
async function print(html) {
  const [, w, h] = /@page\{size:([.\d]+)pt ([.\d]+)pt/.exec(html)
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (const [, part] of html.matchAll(/<section>(.*?)<\/section>/g)) {
    const p = doc.addPage([+w, +h])
    for (const [, x, y, size, text] of part.matchAll(
      /<span style="left:([.\d]+)pt;top:([.\d]+)pt;font-size:([.\d]+)pt;[^"]*">([^<]+)<\/span>/g,
    ))
      p.drawText(text, { font, size: +size, x: +x, y: +h - y - size * 0.868 })
  }
  return doc.save()
}
async function reopen(bytes, scales) {
  const pdf = await open(bytes)
  const fingerprints = []
  try {
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n)
      const { items } = await page.getTextContent()
      const text = items.map(({ str, transform, width, height }) => [str, transform, width, height])
      fingerprints.push(hash(JSON.stringify(text)))
      for (const scale of scales) {
        const viewport = page.getViewport({ scale })
        const canvas = pdf.canvasFactory.create(viewport.width, viewport.height)
        try {
          await page.render({ canvasContext: canvas.context, viewport }).promise
          fingerprints.push(hash(canvas.context.getImageData(0, 0, viewport.width, viewport.height).data))
        } finally {
          pdf.canvasFactory.destroy(canvas)
        }
      }
    }
    return fingerprints
  } finally {
    await pdf.loadingTask.destroy()
  }
}
const round = (n) => Number(n.toFixed(3))
const percentile = (a, p = 0.5) => a.toSorted((a, b) => a - b)[Math.ceil(a.length * p) - 1]
function summary([a, b]) {
  const before = percentile(a),
    after = percentile(b)
  return {
    trials: a.length,
    beforeMs: round(before),
    afterMs: round(after),
    speedup: round(before / after),
    ...(a.length >= 20
      ? { beforeP95: round(percentile(a, 0.95)), afterP95: round(percentile(b, 0.95)) }
      : {}),
  }
}
// Use PDF.js's native Node canvas to measure mixed Chinese/Latin text.
// Include normal paragraphs, dense fits and explicit overflow notes.
function reflow(factory) {
  const runs = [],
    blocks = [],
    translations = []
  for (const x of [35, 315])
    for (let i = 0; i < 8; i++) {
      const rows = Array.from({ length: 7 }, (_, j) => ({
        x,
        end: x + 245,
        y: 35 + (7 * i + j) * 12,
        size: 10,
        operator: runs.length + j,
        ordinal: runs.length + j,
        line: runs.length + j,
        key: 'Sample' + (runs.length + j),
        supported: true,
      }))
      blocks.push({
        text: rows.map((r) => r.key).join(' '),
        x: x / 600,
        y: (rows[0].y - 10) / 800,
        bottom: rows.at(-1).y / 800,
      })
      runs.push(...rows)
      const text =
        '分别测量不同参数对模型表现的影响。图 ' +
        blocks.length +
        '(b) 记录训练结果，表 4 列出了准确率、F1 和召回率。'
      translations.push(text.repeat([3, 4, 5, 6][i % 4]))
    }
  const geometry = { runs, width: 600, height: 800, obstacles: [] }
  const page = { num: 1, blocks, translations }
  const cold = [[], []],
    warm = [[], []]
  const canvas = factory.create(1, 1)
  let reference
  const previous = globalThis.document
  globalThis.document = { createElement: () => canvas.canvas }
  try {
    for (let trial = 0; trial < 5; trial++)
      for (const i of trial % 2 ? [1, 0] : [0, 1]) {
        const font = sides[i].typography()
        for (let j = -2; j < 20; j++) {
          const start = performance.now()
          const layout = sides[i].typeset(page, geometry, font)
          const elapsed = performance.now() - start
          if (j === -2) cold[i].push(elapsed)
          if (j >= 0) warm[i].push(elapsed)
          if (j === -2 || j === 19) {
            if (reference) assert.deepEqual(layout, reference)
            else reference = layout
          }
        }
      }
  } finally {
    factory.destroy(canvas)
    if (previous) globalThis.document = previous
    else delete globalThis.document
  }
  console.log(
    JSON.stringify({
      label: 'mixed-zh',
      paragraphs: blocks.length,
      notes: reference.notes.length,
      first: summary(cold),
      warm: summary(warm),
    }),
  )
}
async function run(label, bytes) {
  const { pages, zoom } = await records(bytes, label === 'tables')
  const pdfs = [await open(bytes), await open(bytes)]
  const cold = [[], []],
    warm = [[], []],
    zoomCold = [[], []],
    zoomWarm = [[], []],
    sizes = []
  let reference
  try {
    for (let trial = -3; trial < 5; trial++) {
      for (const i of trial % 2 ? [0, 1] : [1, 0]) {
        const pdf = pdfs[i],
          side = sides[i]
        let stats
        const at = performance.now()
        const result = await side.dual(
          bytes,
          pages,
          print,
          (_, s) => {
            stats = s
          },
          { ops: OPS, pdf, measure },
        )
        const elapsed = performance.now() - at
        if (trial >= 0) warm[i].push(elapsed)
        if (trial !== -3) continue
        cold[i].push(elapsed)
        sizes[i] = result.byteLength
        assert(stats.placed > 0)
        if (label === 'tables') assert.equal(stats.placed, 32 * 24)
        const exportCheck = await reopen(result, [1])
        assert.equal(exportCheck.length, pages.length * 2)
        let preview
        if (zoom) {
          const start = performance.now()
          const plate = await side.plate(pdf, zoom.num, zoom.layout)
          zoomCold[i].push(performance.now() - start)
          preview = await reopen(plate, [1, 1.5, 2])
        }
        const value = { stats, exportCheck, preview }
        if (reference) assert.deepEqual(value, reference)
        else reference = value
      }
    }
    if (label === 'tables') reflow(pdfs[0].canvasFactory)
    for (let j = 0; j < 4; j++)
      for (const i of j % 2 ? [0, 1] : [1, 0]) {
        const pdf = await open(bytes)
        try {
          let stats
          const at = performance.now()
          await sides[i].dual(
            bytes,
            pages,
            print,
            (_, s) => {
              stats = s
            },
            { ops: OPS, pdf, measure },
          )
          cold[i].push(performance.now() - at)
          assert.deepEqual(stats, reference.stats)
          if (!zoom) continue
          const start = performance.now()
          const data = await sides[i].plate(pdf, zoom.num, zoom.layout)
          zoomCold[i].push(performance.now() - start)
          assert.deepEqual(await reopen(data, [1, 1.5, 2]), reference.preview)
        } finally {
          await pdf.loadingTask.destroy()
        }
      }
    if (zoom)
      for (let j = -2; j < 5; j++)
        for (const i of j % 2 ? [1, 0] : [0, 1])
          for (let t = 0; t < 20; t++) {
            const at = performance.now()
            const data = await sides[i].plate(pdfs[i], zoom.num, zoom.layout)
            const elapsed = performance.now() - at
            if (j >= 0) zoomWarm[i].push(elapsed)
            if (t === 19) assert.deepEqual(await reopen(data, [1, 1.5, 2]), reference.preview)
          }
    console.log(
      JSON.stringify({
        label,
        stats: reference.stats,
        bytes: sizes,
        exportFirst: summary(cold),
        exportWarm: summary(warm),
        ...(zoom
          ? { platePage: zoom.num, plateFirst: summary(zoomCold), plateWarm: summary(zoomWarm) }
          : {}),
      }),
    )
  } finally {
    for (const p of pdfs) await p.loadingTask.destroy()
  }
}
await run('tables', await tables())
if (process.argv.includes('--papers')) {
  // Licensed local fixtures in tests/translation-layout/README.md.
  for (const [file, sha] of [
    ['bert', '987545ffb087f1ece898142c403a516baeabeb70ce19089397fac6f7db12c3d4'],
    ['bart', '3562c723fe7bebb8b362533122b3ca5c065037c8e8d67460654cf3740652bb59'],
    ['joss-03021', '163e1f3a1c502b0cc9005144811a69e03104cf009b75b028cba6dd6b725fef0e'],
  ]) {
    const data = readFileSync('tmp/real-papers/' + file + '.pdf')
    assert.equal(hash(data), sha)
    await run(file, data)
  }
}
