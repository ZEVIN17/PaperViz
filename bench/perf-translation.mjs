// The live switch spends Codex quota on one hash-pinned, bundled English guide.
// No profile, prompt, account data or model output is printed. SQLite is disposable.
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

const live = process.argv.includes('--live-luna')
const repeated = process.argv.includes('--repeated')
assert(!(live && repeated))
const provider = process.argv.find((v) => v.startsWith('--provider='))?.slice(11) || 'codex'
const parallel = process.argv.find((v) => v.startsWith('--parallel='))?.slice(11) || 'auto'
assert(['auto', 'single', 'two', 'four', 'eight'].includes(parallel))
assert(['codex', 'claude', 'opencode', 'dsh', 'api', 'local'].includes(provider))
if (live) assert.equal(provider, 'codex')
const root = resolve(process.argv.find((v) => v.startsWith('--root='))?.slice(7) || '.')
const load = (file) => import(pathToFileURL(join(root, file)))
const { group, readingLines } = await load('src/structure.js')
const { translationSession, translationBlocks } = await load('src/translation-jobs.js')
const { translationService } = await load('src/translation-service.js')
const { checkPassage } = await load('src/translator.js')
const {
  default: { Store, hash },
} = await load('desktop/store.cjs')
const {
  default: { change },
} = await load('desktop/translation.cjs')
const {
  default: { createAI, defaults },
} = await load('desktop/connect/ai.cjs')
const name = repeated ? 'Repeated.pdf' : 'PaperViz-Guide-en.pdf'
async function repeatedSlides() {
  const { PDFDocument } = await import('pdf-lib')
  const doc = await PDFDocument.create()
  for (let n = 0; n < 900; n++) doc.addPage().drawText('ABSTRACT', { x: 50, y: 630, size: 20 })
  return Buffer.from(await doc.save())
}
const bytes = repeated ? await repeatedSlides() : readFileSync(join('sample', name))
if (!repeated) assert.equal(hash(bytes), 'e972d62e608661f7b780dd74575a9712b972677ee1b041d1a8b607b7a9798aa7')
const pages = []
const pdf = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise
try {
  for (let num = 1; num <= pdf.numPages; num++) {
    const p = await pdf.getPage(num)
    const { pageWidth: width, pageHeight: height, pageX, pageY } = p.getViewport({ scale: 1 }).rawDims
    const lines = readingLines((await p.getTextContent()).items, width, height, pageX, pageY)
    const blocks = group(lines, height).map((b) => ({ ...b, x: b.x / width }))
    pages.push({ num, width, height, blocks, body: blocks.map((b) => b.text).join('\n') })
  }
} finally {
  await pdf.loadingTask.destroy()
}
const items = translationBlocks(pages, 'zh')
assert.equal(items.length, repeated ? 900 : 200)
const model = live ? 'gpt-6-luna' : 'offline',
  effort = live ? 'medium' : ''
const cfg = {
  ...defaults,
  provider,
  translation: provider,
  linked: live || provider === 'codex',
  choices: { [provider]: { model, effort, enabled: true } },
}
if (provider === 'local' || provider === 'api') cfg[provider] = { ...cfg[provider], model }
mkdirSync('tmp', { recursive: true })
const dir = mkdtempSync(resolve('tmp/perf-guide-'))
const store = new Store(join(dir, 'library'))
const cwd = join(dir, 'empty')
mkdirSync(cwd)
const ai = createAI({ cwd, config: () => cfg, electron: {}, send: () => {} })
const t = (zh, en) => en
const id = store.importPDF(bytes, name).id
for (const page of pages) store.index(id, page.num, page)
const requests = []
let active = 0,
  commits = 0,
  peak = 0,
  first,
  started
async function call(op, data) {
  if (op === 'tr.delta') {
    const saved = change(store, data)
    commits++
    if (active || requests.length) first ??= performance.now() - started
    return saved
  }
  if (op === 'connect.stop') return ai.stop(data.id)
  assert.equal(op, 'connect.translate')
  assert.equal(data.expected.model, model)
  const row = { hash: hash(data.text), chars: data.text.length }
  requests.push(row)
  peak = Math.max(++active, peak)
  const begin = performance.now()
  try {
    if (live) return await ai.start(data, true)
    // Fixed overhead plus length-dependent decode time. Re-run the full
    // envelope parser, source checks, transaction and progress projection.
    await delay(30 + data.text.length * 0.05)
    return data.text.replace(/^(⟦PV\d+⟧ )?/gm, '$1译文 ')
  } finally {
    active--
    row.ms = Math.round(performance.now() - begin)
    if (live) console.log('batch', requests.indexOf(row) + 1, row.chars, row.ms)
  }
}
try {
  if (live) {
    const menu = await ai.models('codex')
    assert(menu.items.some((m) => m.id === model && m.effort.includes(effort)))
  }
  const service = translationService({ ...cfg, ...ai.describe(cfg) }, t)
  const session = translationSession(id, null, call, randomUUID)
  const close = session.subscribe(() => {})
  started = performance.now()
  await session.run({
    items,
    pages,
    position: { current: { page: 1, offset: 0 } },
    target: 'zh',
    provider,
    parallel,
    service,
    glossary: '',
    t,
    whole: true,
  })
  const ms = Math.round(performance.now() - started)
  const state = session.snapshot()
  close()
  assert.equal(state.phase, 'saved', state.error || state.phase)
  assert.equal(state.problems.size, 0)
  const record = store.records(id).tr[0]
  assert.equal(Object.keys(record.items).length, items.length)
  const issues = {}
  for (const { key, text } of items) {
    assert.equal(record.sources[key], text)
    const answer = record.items[key]
    assert(answer.trim() && !/⟦PV\d+⟧/.test(answer))
    const issue = checkPassage(text, answer).issue
    if (issue) (issues[issue] ??= []).push(key)
  }
  const digest = (values) => createHash('sha256').update(JSON.stringify(values)).digest('hex')
  if (live && process.argv.includes('--audit')) {
    const out = mkdtempSync(resolve('tmp/guide-audit-'))
    writeFileSync(join(out, 'guide.json'), JSON.stringify({ items: record.items, requests }))
  }
  console.log(
    JSON.stringify({
      live,
      provider,
      parallel,
      model,
      effort,
      pages: pages.length,
      blocks: items.length,
      requests: requests.length,
      commits,
      peak,
      first: Math.round(first),
      ms,
      issues,
      inputs: digest(requests.map((r) => r.hash).sort()),
      outputs: digest(items.map((b) => record.items[b.key])),
    }),
  )
} finally {
  ai.disconnect()
  store.close()
  rmSync(dir, { recursive: true, force: true })
}
