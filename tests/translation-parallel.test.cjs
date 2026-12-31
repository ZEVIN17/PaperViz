const test = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { setImmediate: tick } = require('node:timers/promises')
const {
  translationSession,
  translationBlocks,
  reconcileTranslations,
} = require('../src/translation-jobs.js')
const { translationService } = require('../src/translation-service.js')
const { createAI, defaults } = require('../desktop/connect/ai.cjs')

const t = (_, en) => en
const cfg = { ...defaults, linked: true, choices: { codex: { model: 'fixture' } } }
const ai = createAI({ config: () => cfg, cwd: '', electron: {} })
const config = { ...cfg, ...ai.describe(cfg) }
const service = translationService(config, t)

function fixture(count, { repeated, failSave } = {}) {
  const id = randomUUID()
  const pages = Array.from({ length: count }, (_, i) => ({
    num: i + 1,
    blocks: [{ text: 'Result on page ' + (repeated ? 1 : i + 1) + '.', bottom: 0.5 }],
  }))
  const requests = [],
    commits = [],
    stops = [],
    saved = {}
  const position = { current: { page: 2, offset: 0 } }
  let stamp = null
  const call = async (op, data) => {
    if (op === 'connect.translate') {
      const gate = Promise.withResolvers()
      requests.push({ ...gate, ...data })
      return gate.promise
    }
    if (op === 'connect.stop') return stops.push(data.id)
    assert.equal(op, 'tr.delta')
    commits.push(data)
    assert.equal(data.expected, stamp)
    if (failSave) throw Error('Disk full')
    await tick()
    stamp = data.stamp
    const delta = JSON.parse(data.value)
    Object.assign(saved, delta.items)
    return { stamp }
  }
  const session = translationSession(id, null, call, randomUUID)
  const close = session.subscribe(() => {})
  const run = (options = {}) =>
    session.run({
      items: translationBlocks(pages, 'zh'),
      pages,
      target: 'zh',
      whole: true,
      position,
      provider: 'codex',
      service,
      glossary: '',
      t,
      ...options,
    })
  return { requests, commits, stops, pages, saved, session, position, run, close }
}
test('Codex prioritizes the visible page, preserves attribution out of order, and resumes only gaps', async () => {
  const f = fixture(12)
  const task = f.run()
  await tick()
  assert.equal(f.requests.length, 8)
  assert.equal(new Set(f.requests.map((r) => r.id)).size, 8)
  assert.equal(f.requests[0].text, 'Result on page 2.')
  f.position.current.page = 9
  f.requests[1].resolve('首轮译文')
  await tick()
  await tick()
  assert.equal(f.requests[8].text, 'Result on page 9.')
  f.session.stop()
  assert.deepEqual(new Set(f.stops), new Set(f.requests.filter((_, i) => i !== 1).map((r) => r.id)))
  for (const r of f.requests) r.resolve('late')
  await task
  assert.equal(Object.keys(f.saved).length, 1)
  const old = f.requests.splice(0)
  const retry = f.run()
  for (let round = 0; round < 4; round++) {
    await tick()
    for (const r of [...f.requests].reverse()) r.resolve('译文 ' + r.text)
    await tick()
  }
  await retry
  assert.equal(f.requests.length, 11)
  assert(!f.requests.some((r) => r.text === old[1].text))
  assert.equal(f.session.snapshot().phase, 'saved')
  for (let i = 1; i <= 12; i++) {
    const text = 'Result on page ' + i + '.'
    assert.equal(f.saved['zh-' + i + '-0'], text === old[1].text ? '首轮译文' : '译文 ' + text)
  }
  f.close()
})
test('parallel full-paper jobs share a limit and queued requests cannot cross a provider change', async () => {
  const a = fixture(10),
    b = fixture(10)
  const tasks = [a.run(), b.run()]
  await tick()
  assert.equal(a.requests.length + b.requests.length, 8)
  reconcileTranslations({ ...config, translationReady: false })
  for (const f of [a, b]) {
    assert.equal(f.stops.length, f.requests.length)
    for (const r of f.requests) r.resolve('late')
    f.close()
  }
  await Promise.all(tasks)
  assert.equal(a.requests.length + b.requests.length, 8)
  assert.deepEqual([a.saved, b.saved], [{}, {}])
})
test('one failed request or commit interrupts siblings immediately and ignores late responses', async () => {
  for (const failSave of [false, true]) {
    const f = fixture(15, { failSave })
    const task = f.run()
    await tick()
    if (failSave) f.requests[0].resolve('已翻译')
    else f.requests[0].reject(Error('HTTP 503'))
    await tick()
    assert.equal(f.session.snapshot().phase, 'failed')
    assert.equal(f.stops.length, 7)
    for (const r of f.requests) r.resolve('late')
    await task
    assert.deepEqual(f.saved, {})
    f.close()
  }
})
test('identical complete envelopes share a successful request only inside the same job', async () => {
  const f = fixture(15, { repeated: true })
  const task = f.run()
  await tick()
  assert.equal(f.requests.length, 1)
  f.requests[0].resolve('结果')
  await task
  assert.equal(Object.keys(f.saved).length, 15)
  f.close()
})
test('a failed SQLite transaction stops queued saves for that run', async () => {
  const f = fixture(12, { failSave: true })
  const task = f.run()
  await tick()
  for (const r of f.requests) r.resolve('译文')
  await task
  await tick()
  assert.equal(f.session.snapshot().phase, 'failed')
  assert.equal(f.commits.length, 1)
  assert.deepEqual(f.saved, {})
  f.close()
})
test('three consecutive refusals pause all workers and drop late responses', async () => {
  const f = fixture(16)
  const task = f.run()
  await tick()
  for (const r of f.requests.slice(0, 3)) r.resolve('I cannot translate this request.')
  await tick()
  assert.equal(f.session.snapshot().phase, 'paused')
  assert.equal(f.session.snapshot().problems.size, 3)
  assert.equal(f.stops.length, 5)
  for (const r of f.requests) r.resolve('late')
  await task
  assert.deepEqual(f.saved, {})
  f.close()
})
test('a whole job uses pages that finished indexing while the previous stamp drained', async () => {
  const f = fixture(3)
  const partial = [f.pages[0], null, null]
  const task = f.run({ pages: partial, items: translationBlocks(partial, 'zh') })
  f.session.observe(f.pages, false)
  await tick()
  assert.equal(f.requests.length, 3)
  for (const r of f.requests) r.resolve('译文')
  await task
  assert.equal(Object.keys(f.saved).length, 3)
  f.close()
})
test('a valid reply breaks the refusal streak even when its save is slow', async () => {
  const f = fixture(4)
  const task = f.run()
  await tick()
  for (const [i, r] of f.requests.entries())
    r.resolve(i === 1 ? '结果' : 'I cannot translate this request.')
  await task
  assert.equal(f.session.snapshot().error, '')
  assert.equal(f.session.snapshot().problems.size, 3)
  assert.equal(Object.keys(f.saved).length, 1)
  f.close()
})
test('choose the current page when a slot opens, then halt queued work on failure', async () => {
  const a = fixture(8),
    b = fixture(28),
    c = fixture(1)
  const first = a.run()
  const second = b.run()
  const single = c.run({ whole: false })
  await tick()
  assert.equal(c.requests.length, 0)
  assert.equal(b.requests.length, 0)
  b.position.current.page = 25
  a.requests[0].resolve('译文')
  await tick()
  await tick()
  assert.equal(b.requests[0].text, 'Result on page 25.')
  b.requests[0].reject(Error('HTTP 503'))
  await tick()
  assert.equal(b.requests.length, 1)
  assert.equal(c.requests.length, 1)
  for (const r of [...a.requests, ...c.requests]) r.resolve('译文')
  await Promise.all([first, second, single])
  for (const f of [a, b, c]) f.close()
})
test('all adapters probe an unknown server once, honor their cap and allow single-file translation', async () => {
  for (const provider of ['local', 'api', 'claude', 'dsh', 'opencode']) {
    for (const parallel of ['auto', 'single', 'eight']) {
      const f = fixture(12)
      const route = { ...config.routes[provider], model: 'fixture', provider }
      const selected = translationService({ ...config, translation: provider, translationRoute: route }, t)
      const task = f.run({ provider, service: selected, parallel })
      await tick()
      const limit = selected.maximum
      assert.equal(limit, 8)
      assert.equal(f.requests.length, parallel === 'eight' ? limit : 1)
      f.requests[0].resolve('译文')
      await tick()
      await tick()
      const peak = parallel === 'single' ? 1 : parallel === 'eight' ? limit : provider === 'api' ? 4 : 2
      assert.equal(f.requests.length, 1 + peak)
      f.session.stop()
      for (const r of f.requests) r.resolve('late')
      await task
      assert.equal(Object.keys(f.saved).length, 1)
      f.close()
    }
  }
})
test('translation route supersedes chat for both protocols, invalidating an earlier authorization', () => {
  const route = {
    ...config.routes.api,
    provider: 'api',
    model: 'translate',
    effort: 'low',
    protocol: 'anthropic',
  }
  const selected = translationService({ ...config, translation: 'api', translationRoute: route }, t)
  assert.equal(selected.expected.protocol, 'anthropic')
  assert.equal(selected.expected.model, 'translate')
  assert.equal(selected.expected.effort, 'low')
  const changed = translationService(
    { ...config, translation: 'api', translationRoute: { ...route, protocol: 'openai' } },
    t,
  )
  assert.notEqual(changed.key, selected.key)
})
test('a simultaneous late success cannot commit after a fatal provider error', async () => {
  const f = fixture(15)
  const task = f.run()
  await tick()
  f.requests[0].reject(Error('HTTP 503'))
  for (const r of f.requests.slice(1)) r.resolve('迟到的译文')
  await task
  await tick()
  assert.equal(f.session.snapshot().phase, 'failed')
  assert.deepEqual(f.commits, [])
  assert.equal(f.requests.length, 8)
  f.close()
})
test('explicit 429s wait for the server, serialize the remaining work and retry each rejection once', async (ctx) => {
  ctx.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const f = fixture(5)
  const task = f.run({ provider: 'api', parallel: 'two' })
  await tick()
  for (const r of f.requests)
    r.reject(Error("Error invoking remote method 'call': Error: HTTP 429 · retry-after=2 · Busy"))
  await tick()
  ctx.mock.timers.tick(1999)
  await tick()
  assert.equal(f.requests.length, 2)
  ctx.mock.timers.tick(1)
  await tick()
  assert.equal(f.requests.length, 3)
  for (let i = 2; i < 7; i++) {
    assert.equal(f.requests.length, i + 1)
    if (i < 4) assert.equal(f.requests[i].text, f.requests[i - 2].text)
    f.requests[i].resolve('译文')
    await tick()
    await tick()
  }
  await task
  assert.equal(f.session.snapshot().phase, 'saved')
  assert.equal(Object.keys(f.saved).length, 5)
  f.close()
})
test('backoff is cancellable and ambiguous failures never trigger automatic replays', async (ctx) => {
  ctx.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const limited = 'HTTP 429 · retry-after=3 · Busy'
  for (const [provider, problem] of [
    ['codex', limited],
    ['local', 'Timeout'],
    ['api', 'HTTP 429 · retry-after=99 · Busy'],
    ['local', limited],
  ]) {
    const f = fixture(1)
    const task = f.run({ provider })
    await tick()
    f.requests[0].reject(Error(problem))
    await tick()
    if (provider === 'local' && problem === limited) f.session.stop()
    else assert.equal(f.session.snapshot().phase, 'failed')
    ctx.mock.timers.tick(99000)
    await tick()
    assert.equal(f.requests.length, 1)
    await task
    f.close()
  }
})
test('pausing a throttled paper does not bypass Retry-After on other papers at the same destination', async (ctx) => {
  ctx.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const { translationQueue } = require('../src/translation-queue.js')
  const controller = new AbortController()
  const route = { ...service, expected: { binding: 'primary' } }
  const a = translationQueue('api', route, 'auto', controller.signal)
  const b = translationQueue('api', route, 'auto', new AbortController().signal)
  const c = translationQueue(
    'api',
    { ...service, expected: { binding: 'changed' } },
    'auto',
    new AbortController().signal,
  )
  const limited = a.query(async () => {
    throw Error('HTTP 429 · retry-after=5 · Busy')
  })
  await tick()
  controller.abort()
  await limited
  let called = 0
  const other = b.query(async () => ++called)
  assert.equal(await c.query(async () => 42), 42)
  ctx.mock.timers.tick(4999)
  await tick()
  assert.equal(called, 0)
  ctx.mock.timers.tick(1)
  assert.equal(await other, 1)
})
test('bounded saves for identical pages keep all source keys and break at a different middle page', async () => {
  for (const parallel of ['single', 'eight']) {
    const f = fixture(900, { repeated: true })
    f.pages[405].blocks[0].text = 'Other result.'
    const task = f.run({ parallel })
    for (let i = 0; i < 100 && f.session.snapshot().busy; i++) {
      await tick()
      for (const req of f.requests) req.resolve(req.text === 'Other result.' ? '另一结果' : '结果')
    }
    await task
    assert.equal(f.requests.length, 2)
    assert(f.commits.length <= 40)
    for (const { value } of f.commits) {
      const { items, sources } = JSON.parse(value)
      assert(Object.keys(items).length <= 32)
      for (const key of Object.keys(items)) {
        const page = Number(key.split('-')[1])
        assert.equal(sources[key], f.pages[page - 1].blocks[0].text)
        assert.equal(items[key], page === 406 ? '另一结果' : '结果')
      }
    }
    assert.equal(Object.keys(f.saved).length, 900)
    f.close()
  }
})
test('automatic expansion waits for a usable response, even after a refusal', async () => {
  const f = fixture(12)
  const task = f.run({ provider: 'api', service: { ...service, concurrency: 4 } })
  await tick()
  for (let i = 0; i < 3; i++) {
    assert.equal(f.requests.length, i + 1)
    f.requests[i].resolve('I cannot translate this request.')
    await tick()
  }
  await task
  assert.equal(f.session.snapshot().phase, 'paused')
  assert.equal(f.requests.length, 3)
  assert.equal(f.commits.length, 0)
  f.close()
})
test('reader reuses only unchanged pages on successive index updates, invalidating OCR and target changes', () => {
  const { translationView } = require('../src/translation-jobs.js')
  const view = translationView()
  const one = { num: 1, blocks: [{ text: 'First' }] },
    two = { num: 2, blocks: [{ text: 'Second' }] }
  const first = view([one, null], 'zh')
  const both = view([one, two], 'zh')
  assert.equal(first.indexed.get(1), both.indexed.get(1))
  assert.deepEqual(both.all, translationBlocks([one, two], 'zh'))
  assert.equal(both.blocks.get('zh-1-0'), both.all[0])
  assert.equal(both.blocks.get('zh-1-00'), undefined)
  assert.equal(both.blocks.get('en-1-0'), undefined)
  assert.equal(both.blocks.get(7), undefined)
  const ocr = { ...one, ocrActive: true, ocrVersion: 'ocr-2', blocks: [{ text: 'Correction' }] }
  const changed = view([ocr, two], 'zh')
  assert.equal(changed.indexed.get(2), both.indexed.get(2))
  assert.deepEqual(changed.all, translationBlocks([ocr, two], 'zh'))
  assert.equal(both.all[0].text, 'First')
  const en = view([ocr, two], 'en')
  assert.equal(en.blocks.get('zh-1-0'), undefined)
  assert.deepEqual(en.all, translationBlocks([ocr, two], 'en'))
  assert.deepEqual(view([one, two], 'zh').all, both.all)
})
test('unrelated successful writes leave review snapshots intact until retry', async () => {
  const f = fixture(5)
  const task = f.run({ parallel: 'single' })
  await tick()
  f.requests[0].resolve('I cannot translate this request.')
  await tick()
  const held = f.session.snapshot().problems
  assert.equal(held.size, 1)
  for (let i = 1; i < 5; i++) {
    f.requests[i].resolve('已完成')
    await tick()
    await tick()
    assert.equal(f.session.snapshot().problems, held)
  }
  await task
  const retry = f.run()
  await tick()
  f.requests[5].resolve('已修复')
  await retry
  assert.equal(held.size, 1)
  assert.equal(f.session.snapshot().problems.size, 0)
  f.close()
})
test('highlight snapshots track legacy standalone, linked and OCR-only entries through edits', () => {
  const { editionIndex, editionProjection, withEdition } = require('../src/translation-session.js')
  const blocks = [0, 1, 2].map((i) => ({ text: String(i), key: 'zh-1-' + i, page: 1, ocrActive: i === 1 }))
  const view = editionProjection(new Map([[1, blocks]]))
  const original = editionIndex({
    items: { 'zh-1-2': '译文' },
    high: { 'zh-1-0': true },
    variants: { 'zh-1-1': [{ source: '1', text: '识别', high: 'linked' }] },
  })
  const first = view(original)
  assert.deepEqual(first.high, { 'zh-1-0': true, 'zh-1-1': 'linked' })
  const edited = withEdition(original, { items: { 'zh-1-2': '修订' }, sources: { 'zh-1-2': '2' } })
  assert.equal(view(edited).high, first.high)
  const erased = withEdition(edited, { high: { 'zh-1-0': false }, sources: { 'zh-1-0': '0' } })
  assert.deepEqual(view(erased).high, { 'zh-1-1': 'linked' })
  assert.deepEqual(view(original).high, first.high)
  assert.deepEqual(view({}).high, {})
})
