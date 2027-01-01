const test = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { setImmediate: tick } = require('node:timers/promises')
const { translationSession } = require('../src/translation-jobs.js')
const { translationQueue } = require('../src/translation-queue.js')

const page = (num, ...text) => ({
  num,
  width: 650,
  height: 850,
  blocks: text.map((s, i) => ({ text: s, x: 0.1, y: 0.1 + i * 0.03, bottom: 0.12 + i * 0.03 })),
})
const one = page(1, 'Opening passage.')
const two = page(2, 'Second passage.')
function setup({
  provider = 'local',
  width = 2,
  model = 'demo',
  first = one,
  prior,
  parallel = 'auto',
  offset = 0,
} = {}) {
  const id = randomUUID(),
    position = { current: { page: 1, offset } }
  const service = { key: provider, expected: { provider, model }, maximum: width, concurrency: width }
  const calls = [],
    writes = [],
    stops = []
  let inflight = 0,
    peak = 0
  const session = translationSession(
    id,
    prior,
    async (op, d) => {
      if (op === 'connect.stop') {
        stops.push(d.id)
        return
      }
      if (op === 'tr.delta') {
        const change = JSON.parse(d.value)
        writes.push(change)
        return { stamp: d.stamp }
      }
      assert.equal(op, 'connect.translate')
      assert.equal(d.glossary, 'field = 领域')
      assert.deepEqual(d.expected, service.expected)
      const pending = Promise.withResolvers()
      calls.push({ ...d, ...pending })
      peak = Math.max(peak, ++inflight)
      try {
        return await pending.promise
      } finally {
        inflight--
      }
    },
    randomUUID,
  )
  const pages = [first, null]
  const close = session.subscribe(() => {})
  const run = (extra = {}) =>
    session.run({
      items: [],
      pages,
      position,
      provider,
      service,
      target: 'zh',
      glossary: 'field = 领域',
      whole: true,
      parallel,
      t: (_, en) => en,
      ...extra,
    })
  return {
    calls,
    writes,
    stops,
    session,
    position,
    close,
    run,
    service,
    peak: () => peak,
    finish: (pages = [first, two]) => session.observe(pages, false, position),
  }
}
test('the visible page starts during indexing, even when the user moves before the reply', async () => {
  for (const provider of ['claude', 'api', 'local', 'dsh', 'opencode']) {
    const f = setup({ provider })
    const job = f.run()
    await tick()
    assert.deepEqual(
      f.calls.map((c) => c.text),
      [one.blocks[0].text],
      provider,
    )
    assert.equal(f.session.snapshot().phase, 'parsing')
    assert.equal(f.writes.length, 0)
    f.position.current.page = 2
    f.finish()
    await tick()
    assert.equal(f.calls.length, 1, provider)
    f.calls[0].resolve('首段。')
    await tick()
    assert.equal(f.calls[1].text, two.blocks[0].text)
    f.calls[1].resolve('第二段。')
    await job
    assert.equal(f.calls.length, 2)
    assert.equal(f.peak(), 1)
    assert.deepEqual(Object.assign({}, ...f.writes.map((w) => w.items)), {
      'zh-1-0': '首段。',
      'zh-2-0': '第二段。',
    })
    f.close()
  }
})
test('early completion releases a serial slot and identical later pages use the one validated response', async () => {
  const f = setup({ parallel: 'single' })
  const job = f.run()
  await tick()
  f.calls[0].resolve('首段。')
  await tick()
  assert.equal(f.writes.length, 0)
  let released = false
  const queued = translationQueue('local', f.service, 'single', new AbortController().signal).schedule(
    async () => {
      released = true
    },
  )
  await tick()
  assert(released)
  f.finish(Array.from({ length: 100 }, (_, i) => page(i + 1, 'Opening passage.')))
  await Promise.all([job, queued])
  assert.equal(f.calls.length, 1)
  assert.equal(Object.keys(Object.assign({}, ...f.writes.map((w) => w.items))).length, 100)
  f.close()
})
test('changed, paused, cancelled or failed indexes never commit the first result', async () => {
  for (const action of ['pause', 'cancel', 'change', 'ocr', 'fail']) {
    const f = setup()
    const job = f.run()
    await tick()
    assert.equal(f.calls.length, 1)
    if (action === 'pause') f.session.observe([one, null], true)
    if (action === 'cancel') f.session.stop('cancelled')
    if (action === 'change') f.finish([page(1, 'Edited.'), two])
    if (action === 'ocr') f.finish([{ ...one, ocrVersion: 'new' }, two])
    if (action === 'fail') f.calls[0].reject(Error('offline'))
    await tick()
    if (action !== 'fail') f.calls[0].resolve('迟到的回复')
    await job
    assert.equal(f.writes.length, 0)
    assert.equal(f.calls.length, 1)
    if (action !== 'fail') assert.deepEqual(f.stops, [f.calls[0].id])
    assert(!f.session.snapshot().busy)
    f.close()
  }
})
test('pending jobs do not send a stale current page after another paper releases the only slot', async () => {
  const f = setup({ parallel: 'single' })
  const hold = Promise.withResolvers()
  const busy = translationQueue('local', f.service, 'single', new AbortController().signal).schedule(
    () => hold.promise,
  )
  const job = f.run()
  await tick()
  assert.equal(f.calls.length, 0)
  f.position.current.page = 2
  f.finish()
  await tick()
  hold.resolve()
  await busy
  await tick()
  assert.equal(f.calls[0].text, 'Second passage.')
  f.calls[0].resolve('第二段。')
  await tick()
  f.calls[1].resolve('首段。')
  await job
  assert.equal(f.calls.length, 2)
  f.close()
})

test('Codex dispatches one wave after indexing using the latest page and selected limit', async () => {
  const index = Array.from({ length: 8 }, (_, i) => page(i + 1, 'Section ' + String.fromCharCode(i + 65)))
  for (const model of ['gpt-6-luna', 'gpt-6.1-terra']) {
    for (const parallel of ['auto', 'single']) {
      const f = setup({ provider: 'codex', model, width: 8, first: index[0], parallel })
      const job = f.run({ pages: [index[0], ...Array(7).fill(null)] })
      await tick()
      assert.equal(f.calls.length, 0)
      assert(!f.session.snapshot().overlapping)
      f.position.current.page = 4
      f.finish(index)
      await tick()
      const limit = parallel === 'auto' ? 8 : 1
      assert.equal(f.calls.length, limit)
      assert.equal(f.calls[0].text, 'Section D')
      for (let i = 0; i < 8; i++) {
        f.calls[i].resolve('节 ' + f.calls[i].text.at(-1))
        await tick()
      }
      await job
      assert.equal(f.peak(), limit)
      assert.equal(f.writes.length, 8)
      f.close()
    }
  }
})

test('a front page arriving after the click starts one request, the other slots still serve the full plan', async () => {
  const f = setup({ provider: 'api', width: 8, parallel: 'eight' })
  const index = Array.from({ length: 8 }, (_, i) => page(i + 1, 'Section ' + String.fromCharCode(i + 65)))
  const job = f.run({ pages: index.map(() => null) })
  await tick()
  assert.equal(f.calls.length, 0)
  f.session.observe([index[0], ...Array(7).fill(null)], false, f.position)
  await tick()
  assert.equal(f.calls.length, 1)
  assert(f.session.snapshot().overlapping)
  f.finish(index)
  await tick()
  assert.equal(f.calls.length, 8)
  assert.equal(f.peak(), 8)
  for (const r of f.calls) r.resolve('节 ' + r.text.at(-1))
  await job
  assert.equal(f.writes.length, 8)
  assert(!f.session.snapshot().overlapping)
  f.close()
})

test('a malformed early answer retains compact model recovery and does not release its probe early', async () => {
  const first = page(1, 'Some findings.', 'Another finding.')
  const f = setup({ first, model: 'qwen2.5:7b' })
  const job = f.run()
  await tick()
  assert.equal(f.calls[0].text, '@A Some findings.\n@B Another finding.')
  f.finish()
  await tick()
  f.calls[0].resolve('@A 合并内容')
  await tick()
  assert.equal(f.calls.length, 2)
  assert.equal(f.calls[1].text, 'Some findings.')
  assert.equal(f.writes.length, 0)
  f.calls[1].resolve('部分发现。')
  await tick()
  assert.equal(f.calls[2].text, 'Another finding.')
  f.calls[2].resolve('另一项发现。')
  await tick()
  f.calls[3].resolve('第二段。')
  await job
  assert.equal(f.calls.length, 4)
  assert.equal(f.writes.length, 3)
  f.close()
})

test('a saved passage, an OCR variant and notation never become speculative requests', async () => {
  for (const [first, prior] of [
    [one, { stamp: 'a', items: { 'zh-1-0': '首段。' }, sources: { 'zh-1-0': one.blocks[0].text } }],
    [
      { ...one, ocrActive: true, ocrVersion: 'v1' },
      { stamp: 'a', variants: { 'zh-1-0': [{ text: '识别首段。', source: one.blocks[0].text }] } },
    ],
    [page(1, 'x² + y²'), undefined],
  ]) {
    const f = setup({ first, prior })
    const job = f.run()
    await tick()
    assert.equal(f.calls.length, 0)
    f.finish()
    await tick()
    assert.equal(f.calls[0].text, two.blocks[0].text)
    f.calls[0].resolve('第二段。')
    await job
    assert.equal(f.calls.length, 1)
    f.close()
  }
})

test('preserve the exact visible offset and uninterrupted repeated masthead when the reader moves', async () => {
  const index = Array.from({ length: 4 }, (_, i) => {
    const p = page(
      i + 1,
      'Journal of Fields',
      ...Array.from({ length: 14 }, (_, k) => 'Passage ' + (i + 1) + ' section ' + k),
    )
    Object.assign(p.blocks[0], { y: 0.03, bottom: 0.045 })
    return p
  })
  const f = setup({ first: index[0], offset: 0.53, parallel: 'single' })
  const job = f.run()
  await tick()
  assert.equal(f.calls[0].text, 'Passage 1 section 13')
  f.calls[0].resolve('第一节末句')
  f.position.current = { page: 3, offset: 0 }
  f.finish(index)
  for (let i = 1; i <= 4; i++) {
    await tick()
    if (i === 1) assert(f.calls[i].text.includes('Passage 3 section 0'))
    f.calls[i].resolve(
      f.calls[i].text.replaceAll('Passage', '段落').replaceAll('Journal of Fields', '领域期刊'),
    )
  }
  await job
  assert.equal(f.calls.length, 5)
  const values = Object.assign({}, ...f.writes.map((w) => w.items))
  assert.equal(Object.keys(values).length, 60)
  for (let n = 1; n <= 4; n++) assert.equal(values['zh-' + n + '-0'], '领域期刊')
  f.close()
})

test('synchronous observers can finish indexing or cancel as the first request starts', async () => {
  for (const cancel of [false, true]) {
    const f = setup()
    let seen = false,
      done = false
    const detach = f.session.subscribe(() => {
      if (seen || !f.session.snapshot().overlapping) return
      seen = true
      if (cancel) f.session.stop('cancelled')
      else f.finish()
    })
    const job = f.run().finally(() => {
      done = true
    })
    await tick()
    assert(seen)
    f.calls[0].resolve('首段。')
    await tick()
    if (!cancel) {
      assert.equal(f.calls.length, 2)
      f.calls[1].resolve('第二段。')
      await tick()
    }
    assert(done)
    await job
    assert.equal(f.session.snapshot().overlapping, false)
    assert.equal(f.session.snapshot().phase, cancel ? 'cancelled' : 'saved')
    assert.equal(f.writes.length, cancel ? 0 : 2)
    detach()
    f.close()
  }
})
