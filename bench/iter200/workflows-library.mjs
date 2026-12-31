// node bench/iter200/workflows-library.mjs <trusted frozen root>
// Each side owns an empty library. Measure public operations through readback.
// Never log paths, user data, document contents or database payloads.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync, renameSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

assert(process.argv[2], 'Provide the frozen source root')
const require = createRequire(import.meta.url)
function version(dir) {
  const load = (file) => require(resolve(dir, 'desktop', file + '.cjs'))
  const source = (file) => require(resolve(dir, 'src', file + '.js'))
  return {
    ...load('store'),
    ...load('entries'),
    ...load('library-location'),
    ...load('pair-note'),
    ...load('saved-entries'),
    ...source('shelf'),
    ...source('structure'),
    ...source('sample'),
    passages: load('passages'),
    composer: load('composer'),
    copy: load('library-copy'),
    revisit: load('revisit').revisit,
    ocr: load('ocr-index'),
    link: load('note-link'),
  }
}
const apps = [version(process.argv[2]), version('.')]
const names = ['The-Reading-Gap', 'PaperViz-Guide-en', 'PaperViz-Guide-zh', 'Measurements']
const docs = names.slice(0, 3).map((n) => readFileSync('sample/' + n + '.pdf'))
async function appendix() {
  const doc = await PDFDocument.create()
  doc.setCreationDate(new Date(0))
  doc.setModificationDate(new Date(0))
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (let n = 1; n <= 500; n++) {
    doc.addPage([420, 560]).drawText('Measurement ' + n + '. Observation in the control group.', {
      font,
      x: 20,
      y: 480,
      size: 12,
    })
  }
  return Buffer.from(await doc.save())
}
docs.push(await appendix())
const sha = (s) => createHash('sha256').update(s).digest('hex')
const ids = docs.map(sha)
const [paper, english, chinese, long] = ids
const folders = [
  { id: 'A', name: 'Methods' },
  { id: 'B', name: 'Results' },
]
const web = {
  format: 'paperviz-web/1',
  projects: folders,
  papers: folders.map(({ id }, i) => ({
    project_id: id,
    id: 'web' + i,
    title: names[0],
    pdf: docs[0].toString('base64'),
    notes: [{ id: 'thought' + i, content: '<p>Question ' + i + '</p>' }],
    highlights: [
      { id: 'h' + i, page_number: i + 1, rects: [{ left: 0.2, top: 0.3, width: 0.1, height: 0.01 }] },
    ],
    sessions: [{ id: 'c' + i, title: 'Reading', messages: [{ role: 'user', content: 'Evidence?' }] }],
  })),
}
// Preserve sequence except for desk rows ordered by the system clock. Generated
// identifiers and wall-clock fields may differ, including inside SQLite JSON.
function signature(value) {
  const generated = new Map()
  const text = JSON.stringify(value, (k, v) => {
    if (
      typeof v === 'number' &&
      v > 1e12 &&
      /^(updated|created|updatedAt|createdAt|stamp|time|snapshotAt|deleted|deletedAt|at)$/.test(k)
    )
      return 'clock'
    if (typeof v === 'string') {
      if (['layout', 'metadata', 'value'].includes(k) && /^[{\[]/.test(v)) return JSON.parse(v)
      if (/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v)) {
        if (!generated.has(v)) generated.set(v, 'generated-id-' + generated.size)
        return generated.get(v)
      }
    }
    return v
  })
  return sha(text)
}
const byId = (a, b) => a.id.localeCompare(b.id)
function verifyBackup(backup, original) {
  // Settings are a key-value map. Restore writes the pin before preferences.
  const copy = JSON.parse(JSON.stringify(backup))
  const byKey = (a, b) => a.key.localeCompare(b.key)
  copy.rows.settings.sort(byKey)
  original.rows.settings.sort(byKey)
  assert.deepEqual(copy, original)
}
async function index(app, store, id) {
  const pdf = await getDocument({
    data: new Uint8Array(store.read(id)),
    verbosity: 0,
    isEvalSupported: false,
    standardFontDataUrl: resolve('node_modules/pdfjs-dist/standard_fonts') + '/',
  }).promise
  try {
    let batch = []
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n)
      const { width, height, rawDims } = page.getViewport({ scale: 1 })
      const { items } = await page.getTextContent()
      const lines = app.readingLines(
        items,
        rawDims.pageWidth,
        rawDims.pageHeight,
        rawDims.pageX,
        rawDims.pageY,
      )
      const blocks = app.group(lines, rawDims.pageHeight).map((b) => ({ ...b, x: b.x / rawDims.pageWidth }))
      batch.push({ num: n, width, height, blocks, body: blocks.map((b) => b.text).join('\n') })
      if (n < 3 || batch.length >= 12 || n === pdf.numPages) {
        store.indexBatch(id, batch, true)
        batch = []
      }
    }
  } finally {
    await pdf.loadingTask.destroy()
  }
  return store.pages(id)
}
async function trial(app, parent) {
  const root = mkdtempSync(join(parent, 'side-'))
  const home = join(root, 'reading')
  const rows = {},
    opened = []
  let store, worker
  function open(dir) {
    const db = new app.Store(dir)
    opened.push(db)
    return db
  }
  async function step(name, run, project = (x) => x) {
    const start = performance.now()
    const value = await run()
    const ms = performance.now() - start
    rows[name] = { ms, hash: signature(project(value)) }
    return value
  }
  try {
    store = open(home)
    store.set('folders', folders)
    store.set('prefs', { lang: 'zh', introduced: true })
    const add = (i) => store.importQueued(docs[i], names[i] + '.pdf', { folder: 'A', practice: !i })
    await step('import', async () => {
      await add(0)
      return store.item(paper)
    })
    await step('batch', async () => {
      const results = []
      for (const i of [1, 2, 3]) results.push(await add(i))
      return results
    })
    const duplicate = await step('duplicate', async () => ({
      row: await add(0),
      count: store.list().papers.length,
    }))
    assert(duplicate.row.duplicate && duplicate.count === 4)
    const corrected = await step('metadata', () => {
      store.patch(long, { title: 'Observations', author: 'Test', metadata: { manual: true } })
      store.patch(long, { title: 'Extracted', author: '' }, true)
      return store.list('Observations').papers
    })
    assert.equal(corrected[0].title, 'Observations')
    const moved = await step('folders', () => {
      store.organize([english, chinese], 'move', 'B', ['A', 'A'])
      const desk = store.list()
      const shelf = app.shelf(desk.papers, desk.folders, 'B', 'all')
      return {
        visible: shelf.visible.sort(byId),
        counts: [...shelf.counts].sort(),
        candidates: store.candidates('B').sort(byId),
      }
    })
    assert.equal(moved.visible.length, 2)
    const indexed = await step('index', async () => {
      const all = []
      for (const id of ids) all.push(await index(app, store, id))
      return all
    })
    assert.deepEqual(
      indexed.map((p) => p.length),
      [4, 11, 11, 500],
    )
    const abstract = await step('abstract', () => {
      const text = store.pages(paper)[0].blocks.find((b) => b.text.startsWith('A return anchor')).text
      return { text, companion: app.companion(text) }
    })
    assert.notEqual(abstract.text, abstract.companion)
    await step('ocrSwitch', () => {
      const expected = store.pages(paper)[1]
      const active = app.ocr.change(store, {
        paper,
        num: 2,
        expected,
        action: 'accept',
        result: { text: expected.body, confidence: 98 },
      })
      const switched = app.ocr.change(store, { paper, num: 2, expected: active, action: 'switch' })
      return [active, switched, store.pages(paper)[1]]
    })
    const fts = await step('fts', () => {
      assert(app.passages.prepare(store.db))
      let built = 0,
        n
      while ((n = app.passages.fill(store.db))) built += n
      return built
    })
    assert.equal(fts, 526)
    const first = await step('firstSearch', () => {
      worker = app.passages.service(home)
      return worker.search({ mode: 'reading', q: 'Measurement 101.' })
    })
    assert.equal(first[0].page, 101)
    const sample = await step('search', async () => {
      const a = await worker.search({ mode: 'reading', q: 'return anchor' })
      const b = await worker.search({ mode: 'passages', q: 'Observation', offset: 40 })
      const matches = await worker.search({ mode: 'papers', q: '阅读' })
      return [a, b, store.list('阅读', matches).papers.sort(byId)]
    })
    assert.equal(sample[1].length, 41)
    const hits = [sample[0].find((r) => r.paper === paper), first[0]]
    assert(hits.every(Boolean))
    const pair = await step('pair', () => ({
      labels: app.citationLabels(store, { hits }),
      note: app.savePair(store, { hits, lang: 'zh' }),
    }))
    assert(pair.note.created)
    await step('marks', () => {
      const marks = [
        {
          id: 'ink',
          page: 1,
          text: abstract.text,
          rects: [{ page: 1, x: 0.12, y: 0.25, w: 0.4, h: 0.04 }],
          color: '#ffa520',
        },
      ]
      store.save(paper, 'marks', 'all', { items: marks })
      store.save(paper, 'pins', 'all', { items: [{ page: 3, text: 'Table 1' }] })
      store.patch(paper, { metadata: { page: 3, offset: 0.31, zoom: 1.35, note: 'n1' } })
      store.set('pin', { paper, page: 3 })
      return [store.item(paper), store.records(paper, true)]
    })
    const edit = (stamp, expected, html) =>
      app.commit(store, {
        paper,
        kind: 'note',
        id: 'n1',
        value: { id: 'n1', stamp, title: 'Evidence', html, updatedAt: 110 },
        edit: { expected, recovery: 'conflict', snapshot: true },
      })
    const changes = await step('edit', () => {
      const created = edit('one', null, '<p>Check the table.</p>')
      const saved = edit('two', 'one', '<p>Check the table on page 3.</p>')
      const conflict = edit('three', 'one', '<p>Preserve the concurrent draft.</p>')
      return [
        created,
        saved,
        conflict,
        app.revisions(store.db, paper, 'n1'),
        app.entries(store.db, paper, 'note', 'n1'),
      ]
    })
    assert(changes[2].conflict && changes[3].length === 1)
    for (let j = 0; j < 80; j++)
      store.save(paper, 'note', 'saved' + j, {
        html: '<p>Measurement ' + j + '</p>',
        title: 'Reading',
        updatedAt: 10 + j,
      })
    const notes = await step('notes', async () => {
      const result = await worker.search({ mode: 'deskNotes', q: 'Measurement', offset: 30 })
      const entry = await worker.search({ mode: 'deskNotes', q: 'Measurement', entry: result.items[0] })
      const key = app.link.parse(new URL(app.link.link(paper, 'n1')))
      return [result, entry, await worker.search({ mode: 'noteLink', ...key })]
    })
    assert(notes[1] && notes[2] === 'n1')
    const chat = await step('draft', () => {
      store.save(paper, 'chat', 'c', {
        stamp: 'a',
        messages: [{ role: 'user', content: 'Which table?', scope: 'page', page: 3 }],
      })
      app.composer.change(store, {
        paper,
        id: 'c',
        edit: { expected: 'a' },
        value: { updatedAt: 200, stamp: 'b', draft: 'Question', draftPage: 3 },
      })
      return app.entries(store.db, paper, 'chat', 'c')
    })
    assert.equal(chat.draft, 'Question')
    const recap = await step('history', async () => [
      await worker.search({ mode: 'history', kind: 'note', paper: long, scope: 'paper' }),
      await worker.search({ mode: 'history', kind: 'chat', paper, scope: 'library', includeHome: true }),
      await worker.search({ mode: 'revisit', paper }),
    ])
    assert.equal(recap[0].length, 1)
    const saved = await step('saved', () => {
      const entries = Array.from({ length: 90 }, (_, i) => ({
        id: 'term' + i,
        page: 1,
        text: 'term ' + i,
        star: true,
        answer: '释义',
        time: i,
      }))
      store.save(paper, 'history', 'lens-v1', { entries })
      const second = app.savedPage(store.db, { offset: 40 })
      const page = app.savedPage(store.db, { offset: 120 })
      const file = join(root, 'terms.md')
      const count = app.exportSaved(store.db, { version: page.version, lang: 'zh', file })
      return [second, page, count, sha(readFileSync(file))]
    })
    assert.equal(saved[2], 90)
    await worker.close()
    worker = null
    const resumed = await step('restart', () => {
      store.close()
      store = open(home)
      return [
        store.item(paper),
        store.records(paper, true),
        app.opening(store.db, paper, 'note', 'n1', () => null),
        app.entries(store.db, paper, 'chat', 'c'),
        app.revisit(store.db, { paper }),
      ]
    })
    assert.equal(resumed[0].metadata.page, 3)
    assert.equal(resumed[2].entries[0].id, 'n1')
    assert.equal(resumed[3].draft, 'Question')
    renameSync(store.file(paper), join(root, 'missing.pdf'))
    assert.throws(() => store.read(paper))
    const repaired = await step('repair', async () => {
      const receipt = await add(0)
      return [receipt, sha(store.read(paper)), app.entries(store.db, paper, 'note', 'n1')]
    })
    assert(repaired[0].duplicate && repaired[1] === paper && repaired[2].stamp === 'two')
    const recovered = await step('trash', () => {
      store.organize([english, chinese], 'trash')
      const trashed = app.shelf(store.list().papers, folders, null, 'trash').visible.sort(byId)
      store.organize([english, chinese], 'restore')
      return [trashed, store.list().papers.sort(byId)]
    })
    assert.equal(recovered[0].length, 2)
    assert.equal(recovered[1].filter((p) => !p.deleted).length, 4)
    const backup = await step(
      'backup',
      () => {
        const file = join(root, 'library.json')
        writeFileSync(file, store.jsonBackup(), { flush: true })
        return readFileSync(file, 'utf8')
      },
      JSON.parse,
    )
    const restored = await step('restore', () => {
      const db = open(join(root, 'restored'))
      const result = db.restoreReport(JSON.parse(backup))
      return [result, db.backup()]
    })
    const original = JSON.parse(backup)
    assert.equal(restored[0].imported, 4)
    verifyBackup(restored[1], original)
    const cloned = await step('copy', () => {
      const receipt = app.copy.snapshot(home, {
        ...app.copy.destination(home, root),
        expected: app.copy.boundSource(store),
      })
      const copy = app.reconnect(receipt.target, () => {})
      opened.push(copy)
      return [receipt.done, copy.backup()]
    })
    verifyBackup(cloned[1], original)
    await step('manage', () => {
      const existing = app.planLibrary(store, join(root, 'restored'), { open: true })()
      store.removeFolder('B')
      return [existing, store.get('folders'), store.list().papers.sort(byId)]
    })
    const legacy = await step('legacy', () => {
      const db = open(join(root, 'legacy'))
      const initial = db.restoreReport(web)
      return [initial, db.restoreReport(web), db.records(paper), db.list()]
    })
    assert.equal(legacy[0].combined, 1)
    assert.equal(legacy[1].skipped, 2)
    const removed = await step('purge', () => {
      store.organize([chinese], 'trash')
      return [store.purge(chinese), store.item(chinese), store.list().papers.sort(byId)]
    })
    assert.equal(removed[0].deleted, 1)
    // Larger note history in the same library. Seed once outside the clock.
    store.tx(() => {
      for (let i = 0; i < 800; i++) {
        store.save(paper, 'note', 'review' + i, {
          title: i % 8 ? 'Reading ' + i : '',
          updatedAt: 1000 + i,
          html:
            '<blockquote>' +
            abstract.text +
            '</blockquote><p><strong>Check ' +
            i +
            '</strong> ' +
            abstract.companion +
            '</p>',
          ...(i % 100 === 0 && { linkedPapers: [long] }),
        })
      }
    })
    worker = app.passages.service(home)
    await worker.search({ mode: 'reading', q: 'return anchor' })
    const remote = await step('linked', () =>
      worker.search({ mode: 'history', kind: 'note', paper: long, scope: 'paper' }),
    )
    assert.equal(remote.length, 9)
    const recent = await step('recap', () => worker.search({ mode: 'revisit', paper }))
    assert.equal(recent.note.length, 2)
    const preferred = await step('preferred', () =>
      app.opening(store.db, paper, 'note', 'n1', () =>
        worker.search({ mode: 'opening', paper, kind: 'note', preferred: 'n1' }),
      ),
    )
    assert.equal(preferred.entries[0].stamp, 'two')
    const filtered = await step('filter', async () => {
      const result = await worker.search({ mode: 'deskNotes', q: '返回锚点', folder: 'A' })
      return [
        result,
        await worker.search({ mode: 'deskNotes', q: '返回锚点', folder: 'A', entry: result.items[0] }),
      ]
    })
    assert(filtered[1])
    return rows
  } finally {
    if (worker) await worker.close()
    for (const db of opened) if (db.db.isOpen) db.close()
    rmSync(root, { recursive: true, force: true })
  }
}
const count = 15
const samples = {}
const parent = resolve('tmp/iter200/workflows-library')
mkdirSync(parent, { recursive: true })
for (let n = -1; n < count; n++) {
  const values = []
  for (const side of n % 2 ? [1, 0] : [0, 1]) values[side] = await trial(apps[side], parent)
  for (const [key, a] of Object.entries(values[0])) {
    const b = values[1][key]
    assert.equal(a.hash, b.hash, key + ' output changed')
    if (n >= 0) (samples[key] ??= []).push([a.ms, b.ms].map((x) => +x.toFixed(6)))
  }
  console.error('library pair', n + 1, 'verified')
}
const report = {
  node: process.version,
  sqlite: process.versions.sqlite,
  arch: process.arch,
  count,
  unit: 'ms',
  pdf: docs.map((b, i) => ({ name: names[i], bytes: b.length, sha256: ids[i] })),
}
report.workflows = Object.entries(samples).map(([task, pairs]) => {
  const percentile = (p) =>
    [0, 1].map((i) => pairs.map((r) => r[i]).sort((a, b) => a - b)[Math.ceil(count * p) - 1])
  const [before, after] = percentile(0.5)
  return {
    task,
    before,
    after,
    p95: percentile(0.95),
    ratio: +(before / after).toFixed(4),
    equal: true,
    pairs,
  }
})
console.log(JSON.stringify(report, null, 2))
