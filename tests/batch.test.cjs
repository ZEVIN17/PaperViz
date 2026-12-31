const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { Store } = require('../desktop/store.cjs')
const { WasmPdfDocument } = require('pdf-oxide-wasm')
const { PDFDocument, degrees } = require('pdf-lib')
const sample = fs.readFileSync(path.join(__dirname, '../sample/The-Reading-Gap.pdf'))
function library(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-batch-'))
  const db = new Store(home)
  t.after(() => {
    db.close()
    fs.rmSync(home, { recursive: true, force: true })
  })
  return db
}
test('fast importer reads ordinary and compressed xrefs and keeps author, title, page and Unicode text', async () => {
  const { fastPages } = await import('../src/fast-pages.js')
  const { classicInfo } = await import('../src/classic-info.js')
  const paper = await PDFDocument.load(sample)
  paper.setTitle('位置恢复 · 研究方法')
  for (const compressed of [false, true]) {
    const bytes = await paper.save({ useObjectStreams: compressed })
    const meta = classicInfo(bytes)
    assert.equal(!!meta, !compressed)
    const index = await fastPages(bytes, WasmPdfDocument)
    assert.equal(index.title, paper.getTitle())
    assert.equal(index.author, paper.getAuthor())
    assert.deepEqual(
      index.pages.map((p) => p.num),
      [1, 2, 3, 4],
    )
    assert(index.pages[0].body.includes('The Reading Gap'))
    assert(index.pages.every((p) => p.blocks.length && p.height > 0 && p.width > 0))
  }
})
test('ambiguous rotation, cropping, blank text and corrupt files require the full PDF.js route', async () => {
  const { fastPages } = await import('../src/fast-pages.js')
  for (const mutate of [
    (d) => d.getPage(2).setRotation(degrees(90)),
    (d) => d.getPage(0).setCropBox(12, 6, 430, 690),
    (d) => d.addPage(),
  ]) {
    const doc = await PDFDocument.load(sample)
    mutate(doc)
    for (const useObjectStreams of [false, true]) {
      await assert.rejects(fastPages(await doc.save({ useObjectStreams }), WasmPdfDocument))
    }
  }
  await assert.rejects(fastPages(new Uint8Array([37, 80, 68, 70]), WasmPdfDocument))
})
test('queued originals are durable, deduplicated under contention and never displace prior OCR', async (t) => {
  const db = library(t)
  const [a, b] = await Promise.all([db.importQueued(sample, 'x.pdf'), db.importQueued(sample, 'y.pdf')])
  assert.equal(a.id, b.id)
  assert.equal([a, b].filter((b) => b.duplicate).length, 1)
  assert.deepEqual(db.read(a.id), sample)
  assert.equal(fs.readdirSync(db.dir).length, 1)
  const old = { num: 1, body: 'OCR', blocks: [{ text: 'OCR' }] }
  db.indexBatch(a.id, [old])
  db.indexBatch(
    a.id,
    [
      { ...old, body: 'wrong' },
      { ...old, num: 2 },
    ],
    true,
  )
  assert.deepEqual(
    db.pages(a.id).map((p) => p.body),
    ['OCR', 'OCR'],
  )
  assert.throws(() =>
    db.indexBatch(a.id, [
      { ...old, num: 3 },
      { ...old, num: 0 },
    ]),
  )
  assert.equal(db.pages(a.id).length, 2)
  assert.throws(() => db.indexBatch(a.id, new Array(129).fill(old)))
  await assert.rejects(db.importQueued(Buffer.from('bad'), 'x.pdf'))
})
test('I/O failure in a queued flush leaves no records or partial files', async (t) => {
  const db = library(t)
  t.mock.method(fs, 'fsync', (fd, cb) => setImmediate(() => cb(Error('ENOSPC'))))
  await assert.rejects(db.importQueued(sample, 'x.pdf'), /ENOSPC/)
  assert.equal(db.list().papers.length, 0)
  assert.equal(fs.readdirSync(db.dir).length, 0)
})
test('vector projection keeps chart operators and unmodified symbols, only replaces matching text', async () => {
  const { project } = await import('../src/aligned.js')
  const page = {
    blocks: [
      { x: 0.1, y: 0.08, bottom: 0.1, text: 'Method' },
      { x: 0.2, y: 0.18, bottom: 0.2, text: '(1)' },
    ],
    translations: ['方法 <A>', '(1)'],
  }
  const source =
    '1 0 0 1 0 0 cm BT /F1 10 Tf 1 0 0 1 50 450 Tm (Method) Tj ET\n0 0 4 12 re f BT 1 0 0 1 100 400 Tm <283129> Tj ET'
  const run = (s, p = page) => project(s, p, 500, 500, (x) => x.length)
  const out = run(source)
  assert.equal(out.stream, source.replace('(Method)', '()'))
  assert(out.html.includes('方法 &lt;A&gt;'))
  assert.throws(() => run(source.replace('Method', 'Bogus')))
  assert.throws(() => run(source + ' BI /Image ID x EI'))
  assert.throws(() => run(source.replace('50 450', '61 450')))
  assert.throws(() => run(source, { ...page, translations: ['a'.repeat(300), '(1)'] }))
})
