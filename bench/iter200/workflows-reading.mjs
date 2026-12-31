// Run from the current checkout with a trusted older checkout as argv[2].
// Both roots use the same dependencies. No browser, desktop profile or external services.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { PDFDocument, rgb } from 'pdf-lib'
import { WasmPdfDocument } from 'pdf-oxide-wasm'
import tesseract from 'tesseract.js'

const roots = [resolve(process.argv[2]), resolve('.')]
assert.notEqual(...roots)
const n = Number(process.argv[3] ?? 21)
assert.ok(Number.isInteger(n) && n > 0)
const sample = readFileSync('sample/The-Reading-Gap.pdf')
const guide = readFileSync('sample/PaperViz-Guide-zh.pdf')
const hash = (v) => createHash('sha256').update(v).digest('hex')
const scratch = resolve('tmp/iter200/layout')
mkdirSync(scratch, { recursive: true })
const home = mkdtempSync(join(scratch, 'reading-'))
const surfaces = { createElement: () => createCanvas(1, 1) }
const freeCanvas = (c) => {
  if (c) c.width = c.height = 1
}
const pixels = (c) => hash(c.getContext('2d').getImageData(0, 0, c.width, c.height).data)
const parse = (b) =>
  getDocument({
    data: new Uint8Array(b),
    verbosity: 0,
    isEvalSupported: false,
    standardFontDataUrl: resolve('node_modules/pdfjs-dist/standard_fonts') + '/',
    cMapUrl: resolve('node_modules/pdfjs-dist/cmaps') + '/',
    cMapPacked: true,
    wasmUrl: resolve('node_modules/pdfjs-dist/wasm') + '/',
  }).promise

async function fixture(scan) {
  const d = await PDFDocument.create()
  d.setCreationDate(new Date(0))
  d.setModificationDate(new Date(0))
  if (scan) {
    const c = createCanvas(960, 360),
      ctx = c.getContext('2d')
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.fillStyle = 'black'
    ctx.font = 'bold 54px Arial'
    ctx.fillText('READING STUDY 2026', 60, 120)
    ctx.fillText('Sample size 124', 60, 230)
    const image = await d.embedPng(c.toBuffer('image/png'))
    d.addPage([480, 180]).drawImage(image, { x: 0, y: 0, width: 480, height: 180 })
  } else {
    const p = d.addPage([612, 792])
    p.drawText('Reading times after a detour', { x: 55, y: 696, size: 21 })
    p.drawText('We compare ten readers in Figure 1 across two different reading tasks.', {
      x: 55,
      y: 645,
      size: 13,
    })
    for (let i = 0; i < 10; i++)
      p.drawRectangle({ x: 65 + i * 46, y: 360, width: 32, height: 80 + 13 * i, color: rgb(0.2, 0.3, 0.5) })
    p.drawText('Figure 1: Reading time in seconds for each participant.', { x: 55, y: 320, size: 13 })
  }
  return Buffer.from(await d.save())
}

// Execute the reader's original non-JSX extraction and rendering functions.
async function app(root) {
  const src = (file) => import(pathToFileURL(join(root, 'src', file + '.js')))
  const req = createRequire(join(root, 'desktop/store.cjs'))
  const { readingLines, group } = await src('structure')
  const { holdPageImages } = await src('page-images')
  const jsx = readFileSync(join(root, 'src/Pdf.jsx'), 'utf8')
  const code = jsx.slice(jsx.indexOf('const textCaches ='), jsx.indexOf('import { createRecognizer }'))
  const reader = new Function(
    'readingLines',
    'group',
    'holdPageImages',
    'document',
    'freeCanvas',
    code.replace(/^export /gm, '') + '\nreturn {textData,extract,readingGeometry,renderImage}',
  )(readingLines, group, holdPageImages, surfaces, freeCanvas)
  const ui = readFileSync(join(root, 'src/ui.jsx'), 'utf8')
  const writing = readFileSync(join(root, 'src/writing.jsx'), 'utf8')
  const escape = new Function(
    ui.slice(ui.indexOf('const escape ='), ui.indexOf('export function Btn')) + '\nreturn escape',
  )()
  const url = new Function(
    'sliceText',
    writing.slice(writing.indexOf('const url ='), writing.indexOf('export function Notes')) +
      '\nreturn url',
  )(req('./slice-text.cjs').sliceText)
  const { quoteHTML } = await src('note-quote')
  const { catalogue, cropURL } = await src('vision-index')
  const crop = new Function('document', 'return (' + cropURL.toString() + ')')(surfaces)
  const { createRecognizer } = await src('ocr')
  const ocr = createRecognizer({
    renderImage: reader.renderImage,
    freeCanvas,
    async load(_, errorHandler) {
      const worker = await tesseract.createWorker(['eng', 'chi_sim'], 1, {
        langPath: home,
        cacheMethod: 'none',
        errorHandler,
      })
      return { ...worker, recognize: (c) => worker.recognize(c.toBuffer('image/png')) }
    },
  })
  return {
    ...reader,
    quote: (id, item) => quoteHTML(id, item, escape, url),
    ...(await src('read-document')),
    ...(await src('fast-pages')),
    ...(await src('selection-pages')),
    ...(await src('vision-preview')),
    catalogue,
    crop,
    ocr,
    ...req('./store.cjs'),
    ...req('./ocr-index.cjs'),
    ...req('./excerpt.cjs'),
    ...req('./pair-note.cjs'),
    ...req('./connect/mirror.cjs'),
  }
}

async function trial(a, task, chart, scan) {
  const dir = mkdtempSync(join(home, 'trial-'))
  const store = new a.Store(join(dir, 'library'))
  const docs = []
  let mirror
  async function open(id) {
    const { doc, pages } = await a.readDocument(
      { id },
      undefined,
      (op, { id, reader }) => store[op](id, reader),
      parse,
      () => true,
    )
    docs.push(doc)
    return { doc, pages }
  }
  async function imported(bytes, name) {
    const [paper, { pages }] = await Promise.all([
      store.importQueued(bytes, name),
      a.fastPages(bytes, WasmPdfDocument),
    ])
    store.indexBatch(paper.id, pages)
    return paper.id
  }
  try {
    let id, other
    if (task === 'guide') id = store.importPDF(guide, 'Guide.pdf').id
    if (task === 'charts') {
      id = await imported(chart, 'Reading times.pdf')
      other = await imported(sample, 'The Reading Gap.pdf')
    }
    if (task === 'notes') {
      id = await imported(sample, 'The Reading Gap.pdf')
      const vault = join(dir, 'vault')
      mkdirSync(vault)
      const config = { vault }
      mirror = a.createMirror({
        store,
        root: dir,
        config: () => config,
        set: (patch) => Object.assign(config, patch),
      })
    }
    const start = performance.now()
    function finish(snapshot) {
      const ms = performance.now() - start
      return { ms: +ms.toFixed(3), output: hash(JSON.stringify(snapshot())) }
    }
    if (task === 'import') {
      id = await imported(sample, 'The Reading Gap.pdf')
      const { doc, pages } = await open(id)
      const [canvas, text] = await Promise.all([a.renderImage(doc, 1, 1.5), a.extract(doc, 1)])
      return finish(() => {
        assert.equal(pages.length, 4)
        assert.match(text.body, /Reading Gap/)
        return [id, pages, text, pixels(canvas)]
      })
    }
    if (task === 'guide') {
      const { doc } = await open(id)
      const layers = []
      for (const num of [1, 2]) {
        const [canvas, { source, contiguous, data }] = await Promise.all([
          a.renderImage(doc, num, 1.25),
          a.textData(doc, await doc.getPage(num)),
        ])
        layers.push({ canvas, data, contiguous, items: source.items })
      }
      const selection = a.selectedText(
        layers.flatMap(({ items }, i) => items.map((item) => ({ page: i + 1, text: item.str }))),
      )
      const pages = a.selectionPages(selection, doc.numPages)
      const citation = a.multiPageText(selection, pages, 'zh')
      return finish(() => {
        assert.deepEqual(pages, [1, 2])
        assert.match(citation, /\[p\. 2\]/)
        assert.match(citation, /\p{Script=Han}/u)
        return [
          citation,
          selection,
          layers.map(({ canvas, data, contiguous, items }) => [
            data,
            contiguous,
            items.map(({ fontName, ...rest }) => ({
              ...rest,
              fontName: fontName.replace(/^g_d[0-9]*_/, ''),
            })),
            pixels(canvas),
          ]),
        ]
      })
    }
    if (task === 'scan') {
      id = (await store.importQueued(scan, 'Scan.pdf')).id
      const { doc } = await open(id)
      const [canvas, text] = await Promise.all([a.renderImage(doc, 1, 1.5), a.extract(doc, 1)])
      store.index(id, 1, text)
      const result = await a.ocr.recognize(doc, 1, { current: null })
      a.change(store, { paper: id, num: 1, expected: store.pages(id)[0], action: 'empty', result })
      const [{ ocrVersion, ...saved }] = store.pages(id)
      return finish(() => {
        assert.equal(text.body.trim(), '')
        assert.equal(saved.ocrActive, true)
        assert.match(saved.body, /124/)
        assert.match(saved.body, /2026/)
        return [saved, pixels(canvas)]
      })
    }
    if (task === 'charts') {
      const output = []
      for (const paper of [id, other]) {
        const { doc, pages } = await open(paper)
        const { entries, mentions } = a.catalogue(pages)
        const item = entries.find((e) => e.kind === (paper === id ? 'fig' : 'table'))
        assert.ok(item)
        const loader = a.createPreviewLoader({
          render: (page, signal) => a.renderImage(doc, page, 1.5, null, signal),
          geometry: (page) => a.readingGeometry(doc, page),
          crop: a.crop,
          decode: loadImage,
        })
        const { area, image, lines } = await loader.load(item, () => true)
        loader.clear()
        output.push([item, mentions.get(item.tag), area, image, lines])
      }
      return finish(() => {
        assert.deepEqual(
          output.map((o) => o[0].page),
          [1, 3],
        )
        for (const [, refs, area, image] of output) {
          assert.ok(refs?.length && area && image.startsWith('data:image/png;base64,'))
        }
        return output
      })
    }
    if (task === 'notes') {
      const { doc } = await open(id)
      const layers = await Promise.all([1, 2].map((num) => a.extract(doc, num)))
      const mark = a.selectedText(
        layers.map(({ blocks }, i) => ({ page: i + 1, text: blocks.find((b) => b.text.length > 42).text })),
      )
      store.save(id, 'marks', 'all', {
        items: [{ ...mark, page: 1, rects: [{ page: 1 }, { page: 2 }], comment: 'Review these sources.' }],
      })
      store.save(id, 'note', 'reading-test', {
        title: 'Source review',
        html: a.quote(id, { ...mark, page: 1 }),
      })
      await mirror.enable({ vault: join(dir, 'vault'), zh: false, allow: true })
      const status = await mirror.sync()
      assert.equal(status.written, 1, status.error)
      const note = readFileSync(join(dir, 'vault', mirror.paperStatus(id).note), 'utf8')
      return finish(() => {
        assert.ok(note.includes('Review these sources.'))
        assert.ok(note.includes('Source review') && note.includes(id + '?note='))
        for (const num of [1, 2]) assert.equal(note.split(id + '?page=' + num + '&text=').length, 3)
        return note
      })
    }
    assert.equal(task, 'pair')
    const hits = []
    for (const [bytes, name] of [
      [sample, 'The Reading Gap.pdf'],
      [chart, 'Reading times.pdf'],
    ]) {
      const paper = await imported(bytes, name)
      const [page] = store.pages(paper)
      hits.push({ paper, page: 1, ...a.locator('reading', true)(page.body, page.blocks) })
    }
    const pair = a.savePair(store, { hits, lang: 'en' })
    const [note] = store.records(pair.owner).note
    const repeated = a.savePair(store, { hits: hits.reverse(), lang: 'en' })
    return finish(() => {
      assert.equal(repeated.created, false)
      assert.equal(repeated.id, pair.id)
      assert.notEqual(hits[0].paper, hits[1].paper)
      for (const hit of hits) assert.ok(note.html.includes(hit.paper + '?page=1'))
      return [note.title, note.html, note.linkedPapers, pair]
    })
  } finally {
    mirror?.stop()
    for (const doc of docs) await doc.loadingTask.destroy()
    store.close()
  }
}

const apps = []
try {
  for (const lang of ['eng', 'chi_sim']) {
    const name = lang + '.traineddata.gz'
    copyFileSync(join('node_modules/@tesseract.js-data', lang, '4.0.0_best_int', name), join(home, name))
  }
  const chart = await fixture(false),
    scan = await fixture(true)
  for (const root of roots) apps.push(await app(root))
  const results = []
  for (const task of ['import', 'guide', 'charts', 'pair', 'notes', 'scan']) {
    const samples = []
    let output, warmup
    for (let i = -1; i < n; i++) {
      const pair = []
      for (const k of i % 2 ? [1, 0] : [0, 1]) {
        const result = await trial(apps[k], task, chart, scan)
        output ??= result.output
        assert.equal(result.output, output, task)
        pair[k] = result.ms
      }
      if (i < 0) warmup = pair
      else samples.push(pair)
    }
    const q = (i, p) => samples.map((pair) => pair[i]).sort((a, b) => a - b)[Math.ceil(n * p) - 1]
    const before = q(0, 0.5),
      after = q(1, 0.5)
    results.push({
      task,
      unit: 'ms',
      before,
      after,
      beforeP95: q(0, 0.95),
      afterP95: q(1, 0.95),
      ratio: +(before / after).toFixed(3),
      equal: true,
      output,
      warmup,
      samples,
    })
    console.error(task, before, after)
  }
  console.log(JSON.stringify({ node: process.version, pairs: n, results }, null, 2))
} finally {
  for (const a of apps) a.ocr.dispose()
  rmSync(home, { recursive: true, force: true })
}
