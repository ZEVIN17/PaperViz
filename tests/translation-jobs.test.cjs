const test = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { setImmediate: tick } = require('node:timers/promises')
const {
  translationSession,
  translationBlocks,
  observeTranslationIndex,
  continueTranslationIndex,
  reconcileTranslations,
} = require('../src/translation-jobs.js')
const { translationService } = require('../src/translation-service.js')
const { editionIndex, editionProjection } = require('../src/translation-session.js')
const t = (a, b) => b
const config = {
  translationReady: true,
  translation: 'local',
  translationModel: 'fixture',
  local: { base: 'http://127.0.0.1:1/v1' },
}
const route = translationService(config, t)
test('preview becomes available for saved translations on the matching page and OCR layer only', () => {
  const key = 'zh-1-0'
  const page = { page: 1, key, text: 'A finding.' }
  const view = (b) => editionProjection(new Map([[1, [b]]]))
  const project = view(page)
  function saved(text, source = page.text) {
    return editionIndex({ items: { [key]: text }, sources: { [key]: source } })
  }
  assert.equal(project({}).readable, false)
  const copied = project(saved(page.text))
  assert.equal(copied.count, 1)
  assert.equal(copied.readable, false)
  assert.equal(project(saved('研究发现。')).readable, true)
  assert.equal(project(saved('研究发现。', 'Another finding.')).readable, false)
  const variants = editionIndex({
    variants: { [key]: [{ text: '识别译文', source: page.text, high: true }] },
  })
  assert.equal(project(variants).readable, false)
  assert.equal(view({ ...page, ocrActive: true })(variants).readable, true)
  assert.equal(view({ ...page, ocrActive: true, text: 'Edited' })(variants).readable, false)
})
const pages = ['First finding.', 'Second finding.'].map((text, i) => ({
  num: i + 1,
  width: 600,
  height: 780,
  blocks: [{ text, x: 0.1, y: 0.1, bottom: 0.2 }],
}))
function fixture() {
  const id = randomUUID()
  const saved = { id: 'all', items: {}, sources: {} }
  const requests = [],
    writes = [],
    stops = [],
    phases = []
  const position = { current: { page: 2, offset: 0 } }
  const call = async (op, data) => {
    if (op === 'records') return { tr: [structuredClone(saved)] }
    if (op === 'connect.stop') return stops.push(data.id)
    const gate = Promise.withResolvers()
    if (op === 'connect.translate') {
      assert.deepEqual(data.expected, route.expected)
      assert.equal(data.glossary, 'finding = 发现')
      requests.push({ ...gate, ...data })
      return gate.promise
    }
    assert.equal(op, 'tr.delta')
    assert.equal(data.paper, id)
    assert.equal(data.expected, saved.stamp ?? null)
    const delta = JSON.parse(data.value)
    writes.push({ ...gate, ...delta })
    await gate.promise
    Object.assign(saved.items, delta.items)
    Object.assign(saved.sources, delta.sources)
    saved.stamp = data.stamp
    return { stamp: saved.stamp }
  }
  const open = (prior) => translationSession(id, prior, call, randomUUID)
  const session = open()
  const close = session.subscribe(() => phases.push(session.snapshot().phase))
  const run = (index = pages, extra = {}) =>
    session.run({
      items: translationBlocks(index, 'zh'),
      pages: index,
      target: 'zh',
      position,
      provider: 'local',
      service: route,
      glossary: 'finding = 发现',
      t,
      whole: true,
      ...extra,
    })
  return { id, session, position, run, open, close, saved, requests, writes, stops, phases }
}

test('three or more differences save the model text once, finish the job and survive resume', async () => {
  const f = fixture()
  const pairs = [
    ['Tilted by 458.', '倾斜 45°。'],
    ['Received 9 March 2024.', '收稿日期为 2024 年 3 月 9 日。'],
    ['A current of 3 A.', '电流为 3 V。'],
    ['See Table 4.', '见图 4。'],
    ['Use x = 1.', '取 y = 1。'],
    ['Read page three.', '请读第4页。'],
    ['See page five.', '见第5页。'],
    [
      'The original text is intentionally left unchanged.',
      'The original text is intentionally left unchanged.',
    ],
    ['The denotation of x.', '记号 ⟦x⟧ 的含义。'],
  ]
  const index = pairs.map(([text], i) => ({ ...pages[0], num: i + 1, blocks: [{ text }] }))
  f.position.current.page = 1
  const task = f.run(index)
  for (const [i, [source, answer]] of pairs.entries()) {
    await tick()
    assert.equal(f.requests[i].text, source)
    f.requests[i].resolve(answer)
    await tick()
    const key = 'zh-' + (i + 1) + '-0'
    assert.deepEqual(f.writes[i]?.items, { [key]: answer })
    assert.deepEqual(f.writes[i].sources, { [key]: source })
    f.writes[i].resolve()
  }
  await task
  assert.equal(f.session.snapshot().phase, 'saved')
  assert.equal(f.session.snapshot().problems.size, 0)
  assert.equal(Object.keys(f.saved.items).length, pairs.length)
  await f.run(index)
  assert.equal(f.requests.length, pairs.length)
  f.close()
})

test('three unusable responses still stop requests, even if the source contains numbers', async () => {
  const f = fixture()
  const index = [1, 2, 3, 4].map((num) => ({
    ...pages[0],
    num,
    blocks: [{ text: 'The sample has ' + num + ' rows.' }],
  }))
  const task = f.run(index)
  for (const response of ['', '⟦PV1⟧ 错位', 'I cannot translate this request.']) {
    await tick()
    f.requests.at(-1).resolve(response)
  }
  await task
  assert.equal(f.requests.length, 3)
  assert.equal(f.writes.length, 0)
  const { phase, problems, error } = f.session.snapshot()
  assert.equal(phase, 'paused')
  assert.deepEqual(
    [...problems.values()].map((row) => row.issue),
    ['content', 'marker', 'refusal'],
  )
  assert.match(error, /no usable translation/i)
  f.close()
})

test('returning to the desk transfers a live index without a new worker, then follows the new reader', async () => {
  const f = fixture()
  const partial = [pages[0], null]
  const task = f.run(partial)
  await tick()
  assert.deepEqual(f.phases, ['preparing', 'parsing'])
  assert.equal(f.requests.length, 0)
  f.close()
  let destroyed = 0
  const doc = {
    loadingTask: {
      destroy: async () => {
        destroyed++
      },
    },
  }
  const index = async ({ alive, progress, cache, missingOnly }) => {
    assert(alive() && missingOnly)
    assert.deepEqual(cache, partial)
    progress(pages)
    return []
  }
  assert(continueTranslationIndex(f.id, doc, index))
  await tick()
  assert.equal(destroyed, 1)
  assert.equal(f.requests[0].text, 'Second finding.')
  f.requests[0].resolve('第二个发现。')
  await tick()
  assert.equal(Object.keys(f.saved.items).length, 0)
  assert.deepEqual(f.session.snapshot().translations, {})
  const returned = f.open()
  assert.equal(returned, f.session)
  const close = returned.subscribe(() => {})
  observeTranslationIndex(f.id, pages, false, { current: { page: 1, offset: 0.2 } })
  f.writes[0].resolve()
  await tick()
  assert.equal(returned.snapshot().translations[2]['zh-2-0'].text, '第二个发现。')
  const old = structuredClone(f.saved)
  close()
  f.requests[1].resolve('第一个发现。')
  await tick()
  f.writes[1].resolve()
  await task
  assert.deepEqual(f.stops, [])
  assert.equal(Object.keys(f.saved.items).length, 2)
  // Opening a different panel can race the final background commit.
  const late = f.open(old)
  assert.notEqual(late, returned)
  assert(late.snapshot().stale)
  const detach = late.subscribe(() => {})
  await tick()
  assert.equal(late.snapshot().stale, false)
  assert.equal(late.snapshot().translations[1]['zh-1-0'].text, '第一个发现。')
  assert.equal(f.requests.length, 2)
  detach()
})

test('pause immediately followed by resume drains the writer and never resends a saved passage', async () => {
  const f = fixture()
  const first = f.run()
  await tick()
  f.requests[0].resolve('第二个发现。')
  await tick()
  f.session.stop()
  const next = f.run()
  await tick()
  assert.equal(f.requests.length, 1)
  f.writes[0].resolve()
  await tick()
  assert.equal(f.requests.length, 2)
  assert.equal(f.requests[1].text, 'First finding.')
  f.session.stop('cancelled')
  assert.deepEqual(f.stops, [f.requests[1].id])
  f.requests[1].resolve('迟到的结果。')
  await Promise.all([first, next])
  assert.deepEqual(f.saved.items, { 'zh-2-0': '第二个发现。' })
  assert.equal(f.session.snapshot().phase, 'cancelled')
  f.close()
  const after = f.open(f.saved)
  assert.equal(after.snapshot().phase, 'cancelled')
})

test('an OCR switch, provider change or trashed paper aborts even after leaving the lens', async () => {
  for (const kind of ['ocr', 'provider', 'trash']) {
    const f = fixture()
    const task = f.run()
    f.close()
    await tick()
    if (kind === 'ocr') observeTranslationIndex(f.id, [pages[0], { ...pages[1], ocrVersion: 'new' }], false)
    if (kind === 'provider') reconcileTranslations({ ...config, translationModel: 'new' })
    if (kind === 'trash') reconcileTranslations(config, [{ id: f.id, deleted: 1 }])
    assert.deepEqual(f.stops, [f.requests[0].id])
    f.requests[0].resolve('旧结果。')
    await task
    assert.equal(f.writes.length, 0)
    assert.equal(f.session.snapshot().phase, kind === 'trash' ? 'cancelled' : 'paused')
  }
})

test('a paused source index can resume; an old worker cannot take over the new document', async () => {
  const f = fixture()
  const partial = [pages[0], null]
  await f.run(partial, { paused: true })
  assert.equal(f.session.snapshot().phase, 'paused')
  assert.equal(f.requests.length, 0)
  const task = f.run(partial)
  await tick()
  f.close()
  const jobs = []
  let closed = 0
  const adopt = () =>
    continueTranslationIndex(
      f.id,
      {
        loadingTask: {
          destroy: async () => {
            closed++
          },
        },
      },
      (opts) => {
        const active = Promise.withResolvers()
        jobs.push({ ...opts, ...active })
        return active.promise
      },
    )
  assert(adopt())
  observeTranslationIndex(f.id, partial, false, f.position)
  assert(adopt())
  jobs[0].progress(pages)
  jobs[0].resolve([])
  await tick()
  assert.equal(f.requests.length, 0)
  assert(jobs[1].alive())
  jobs[1].resolve([2])
  await task
  await tick()
  assert.equal(closed, 2)
  assert.equal(f.session.snapshot().phase, 'paused')
  assert.equal(f.requests.length, 0)
})

test('a failed commit cannot increase progress, and retry still uses the original source', async () => {
  const f = fixture()
  const task = f.run()
  await tick()
  f.requests[0].resolve('第二个发现。')
  await tick()
  f.writes[0].reject(Error('write failed'))
  await task
  assert.equal(f.session.snapshot().phase, 'failed')
  assert.equal(f.session.snapshot().error, 'write failed')
  assert.deepEqual(f.session.snapshot().translations, {})
  const retry = f.run()
  await tick()
  assert.equal(f.requests[0].text, f.requests[1].text)
  f.session.stop()
  f.requests[1].reject(Error('aborted'))
  await retry
  assert.equal(f.session.snapshot().phase, 'paused')
  f.close()
})

test('verbatim PDF control glyphs survive reopening without counting a blank model reply', async () => {
  const f = fixture()
  const index = [{ ...pages[0], blocks: [{ text: '\x10' }, { text: '\x11' }] }]
  const task = f.run(index)
  await tick()
  assert.equal(f.requests.length, 0)
  assert.deepEqual(f.writes[0].items, { 'zh-1-0': '\x10', 'zh-1-1': '\x11' })
  f.writes[0].resolve()
  await task
  f.close()
  const view = editionProjection(new Map([[1, translationBlocks(index, 'zh')]]))
  assert.equal(view(editionIndex(f.saved)).count, 2)
  assert.equal(view(editionIndex({ items: f.saved.items })).count, 0)
  const copy = structuredClone(f.saved)
  copy.items['zh-1-0'] = '\x11'
  assert.equal(view(editionIndex(copy)).count, 1)
  const ocr = [{ ...index[0], ocrActive: true, ocrVersion: 'scan' }]
  const variants = { 'zh-1-0': [{ source: '\x10', text: '\x10' }] }
  const projected = editionProjection(new Map([[1, translationBlocks(ocr, 'zh')]]))
  assert.equal(projected(editionIndex({ variants })).count, 1)
})

test('blank, malformed and mismatched legacy entries never qualify as a completed edition', () => {
  const indexed = new Map(translationBlocks(pages, 'zh').map((b) => [b.page, [b]]))
  for (const invalid of [null, false, 42, {}, '', '  \u200b\n']) {
    const record = {
      items: { 'zh-1-0': invalid, 'zh-2-0': '另一篇论文的译文。' },
      sources: { 'zh-2-0': 'Different finding.' },
    }
    assert.equal(editionProjection(indexed)(editionIndex(record)).count, 0)
  }
})
