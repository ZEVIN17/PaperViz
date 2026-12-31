// node bench/perf-search.mjs path/to/frozen/source
// node bench/perf-search.mjs path/to/built-baseline path/to/built-candidate
// One argument measures the matcher and worker. Two run isolated Electron pairs.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const require = createRequire(import.meta.url)
const { Store, hash } = require('../desktop/store.cjs')
const { prepare, fill } = require('../desktop/passages.cjs')
const roots = [
  resolve(process.argv[2]),
  process.argv[3] ? resolve(process.argv[3]) : fileURLToPath(new URL('..', import.meta.url)),
]
const source = roots.map((root) => {
  const digest = createHash('sha256')
  for (const file of ['src/paper-find.js', 'desktop/desk-notes.cjs', 'desktop/passages.cjs'])
    digest.update(readFileSync(join(root, file)))
  if (process.argv[3]) digest.update(readFileSync(join(root, 'dist/app.js')))
  return digest.digest('hex').slice(0, 12)
})
const report = { node: process.version, arch: process.arch, source }
const round = (value) => +value.toFixed(3)
function stats(samples) {
  const sorted = [...samples].sort((a, b) => a - b)
  return {
    n: samples.length,
    median: round(sorted[Math.floor((samples.length - 1) / 2)]),
    p95: round(sorted[Math.ceil(samples.length * 0.95) - 1]),
  }
}
function compare(samples) {
  const [before, after] = samples.map(stats)
  return { before, after, medianSpeedup: round(before.median / after.median) }
}

async function measure(name, inputs, perform, check = assert.deepEqual) {
  const cold = [[], []],
    times = [[], []],
    rounds = [[], []]
  for (let run = -2; run < 5; run++) {
    const sums = [0, 0]
    for (const [i, input] of inputs.entries()) {
      const results = []
      for (const m of (i + run) % 2 ? [1, 0] : [0, 1]) {
        const start = performance.now()
        results[m] = await perform(m, input)
        const ms = performance.now() - start
        if (run === -2 && !i) cold[m].push(ms)
        if (run >= 0) times[m].push(ms)
        sums[m] += ms
      }
      if (run === -2) check(results[1], results[0])
    }
    if (run >= 0) sums.forEach((ms, m) => rounds[m].push(ms))
  }
  report[name] = {
    firstMs: cold.map(([ms]) => round(ms)),
    queryMs: compare(times),
    roundMs: compare(rounds),
  }
}

async function paper() {
  const matchers = await Promise.all(
    roots.map((root) => import(pathToFileURL(join(root, 'src/paper-find.js')))),
  )
  // As in bench/paper-find.cjs, with unique folios and alternating PDF radicals.
  const line = 'We present a new measure for each of the recorded samples. 研究记录 · 结果来自观测。'
  const pages = Array.from({ length: 1000 }, (_, i) => ({
    num: i + 1,
    body:
      Array(54)
        .fill(i % 2 ? line : line.replace('自', '⾃'))
        .join('\n') +
      '\n' +
      (i + 1),
  }))
  const scan = (m, q) => {
    const tasks = matchers[m].paperMatcher(q)(pages)
    let step = tasks.next()
    while (!step.done) step = tasks.next()
    return step.value
  }
  const terms = [
    'e',
    're',
    '结果',
    'observations',
    'sample',
    '观测。',
    '研究记录',
    'we present a new measure',
  ]
  await measure('paper', terms, scan, (a, b) => {
    assert.equal(a.total, b.total)
    assert.deepEqual([...a.groups.keys()], [...b.groups.keys()])
    for (const [n, { page, first, positions }] of b.groups) {
      const group = a.groups.get(n)
      assert.equal(group.page, page)
      assert.equal(group.first, first)
      assert.deepEqual(group.positions, positions)
    }
  })
  const hits = matchers.map((_, m) => scan(m, 'sample'))
  for (let i = 0; i < 100; i++) {
    const at = (i * 7919) % hits[0].total
    assert.deepEqual(matchers[0].resultSlice(hits[0], at, 24), matchers[1].resultSlice(hits[1], at, 24))
  }
}

function library(root) {
  const db = new Store(root)
  // Same text and embedded figure density as bench/desk-note-query.cjs.
  const img = '<img src="data:image/png;base64,' + 'abCD0341'.repeat(4096) + '"/>'
  const text = '<p>A paragraph of reading notes about retrieval.</p>'.repeat(9)
  db.tx(() => {
    const add = db.db.prepare("INSERT INTO records VALUES(?,'note',?,?,?)")
    const pages = db.db.prepare('INSERT INTO pages VALUES(?,?,?,?)')
    for (let i = 0; i < 420; i++) {
      const id = hash(Buffer.from('paper' + i))
      db.recordImport(id, 'Methods ' + i + '.pdf', {})
      for (let j = 1; j <= 3; j++) {
        const body = 'A study of models. 取样检验。'.repeat(18) + i
        pages.run(id, j, body, JSON.stringify({ blocks: [{ text: body }] }))
      }
      for (let n = i; n < 2100; n += 420) {
        const html = (n % 4 ? '' : img) + text + (n % 37 ? '' : 'sparse observations 交<b>叉</b>检验')
        add.run(id, 'note' + n, JSON.stringify({ html, title: 'Reading ' + n, topic: 'Assessment' }), n)
      }
    }
  })
  assert(prepare(db.db))
  while (fill(db.db)) {}
  return db
}

async function desk() {
  const root = mkdtempSync(join(tmpdir(), 'pv-search-'))
  const db = library(root)
  const workers = roots.map((dir) => require(join(dir, 'desktop/passages.cjs')).service(root))
  try {
    await Promise.all(workers.map((worker) => worker.search({ q: 'control', mode: 'passages' })))
    const terms = [
      'not here',
      'observations',
      'reading notes',
      'sparse',
      'retrieval',
      'absent value',
      '交叉',
      'models',
    ]
    await measure('desk', terms, async (m, q) => {
      const ids = await workers[m].search({ q, mode: 'papers' })
      return db.list(q, ids)
    })
    await measure('notesAfterDesk', terms, (m, q) => workers[m].search({ q, mode: 'deskNotes' }))
  } finally {
    await Promise.all(workers.map((worker) => worker.close()))
    db.close()
    rmSync(root, { recursive: true, force: true })
  }
}
if (process.argv[3]) {
  report.ui = await require('./perf-search-ui.cjs')(roots, library, compare)
} else {
  await paper()
  await desk()
}
console.log(JSON.stringify(report, null, 2))
