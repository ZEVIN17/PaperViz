const { test } = require('node:test')
const assert = require('node:assert/strict')
const { setImmediate: tick } = require('node:timers/promises')
const { translateBlocks } = require('../src/translator.js')
const { translationQueue } = require('../src/translation-queue.js')

function deck(labels) {
  return [...labels].map((label, i) => ({
    page: i + 1,
    key: 'zh-' + (i + 1) + '-0',
    text: 'Study section ' + label,
  }))
}
function capture() {
  const calls = []
  const writes = []
  const values = {}
  let running = true
  return {
    calls,
    writes,
    values,
    cancel: () => {
      running = false
    },
    options: {
      active: () => running,
      priority: () => 1,
      query: (text) => {
        const pending = Promise.withResolvers()
        calls.push({ text, ...pending })
        return pending.promise
      },
      write: async (rows) => {
        for (const key in rows) assert(!Object.hasOwn(values, key))
        writes.push(rows)
        Object.assign(values, rows)
      },
    },
  }
}
test('visible duplicate plus other distinct sections use separate slots and cancel without losing accepted siblings', async () => {
  for (const current of [1, 3]) {
    const f = capture()
    const items = deck('AAAABCDE')
    const task = translateBlocks(items, {
      ...f.options,
      concurrency: 4,
      priority: () => current,
    })
    await tick()
    assert.deepEqual(
      f.calls.map((x) => x.text.at(-1)),
      ['A', 'B', 'C', 'D'],
    )
    f.calls[0].resolve('主题 A')
    await tick()
    assert.equal(f.writes.length, 1)
    assert.deepEqual(
      Object.keys(f.values).sort(),
      items.slice(0, 4).map((b) => b.key),
    )
    f.cancel()
    for (const call of f.calls) call.resolve('迟到的答案')
    await task
    assert.equal(Object.keys(f.values).length, 4)
    const resumed = []
    await translateBlocks(
      items.filter((b) => !f.values[b.key]),
      {
        active: () => true,
        concurrency: 4,
        query: async (text) => {
          resumed.push(text.at(-1))
          return text
        },
        write: async () => {},
      },
    )
    assert.deepEqual(resumed.sort(), ['B', 'C', 'D', 'E'])
  }
})

test('interleaved repeats do not occupy independent slots, including beyond 256 pages', async () => {
  for (const pairs of [6, 180]) {
    const f = capture()
    const labels = 'AB'.repeat(pairs) + 'CDEF'
    const items = deck(labels)
    const task = translateBlocks(items, {
      ...f.options,
      concurrency: 4,
      priority: () => 2 * pairs,
    })
    await tick()
    assert.deepEqual(
      f.calls.map((q) => q.text.at(-1)),
      ['B', 'A', 'C', 'D'],
    )
    f.calls[0].resolve('主题 B')
    await tick()
    assert(Object.hasOwn(f.writes[0], items[2 * pairs - 1].key))
    assert.equal(Object.keys(f.values).length, pairs)
    assert(f.writes.every((w) => Object.keys(w).length <= 32))
    f.cancel()
    for (const call of f.calls) call.resolve('迟到')
    await task
    for (const b of items) assert.equal(f.values[b.key], b.text.endsWith('B') ? '主题 B' : undefined)
  }
})

test('an extended deck beyond the replay budget keeps a bounded cache', async () => {
  const items = Array.from({ length: 257 * 2 }, (_, i) => ({
    page: i + 1,
    key: 'zh-' + (i + 1) + '-0',
    text: 'Topic ' + String(i % 257).padStart(3, '0'),
  }))
  const f = capture()
  let calls = 0
  await translateBlocks(items, {
    ...f.options,
    concurrency: 4,
    query: async (text) => {
      calls++
      return text
    },
  })
  assert.equal(calls, 258)
  for (const item of items) assert.equal(f.values[item.key], item.text)
})

test('the first confirmed batch saves the entire repeated run before a service expands concurrency', async () => {
  for (const provider of ['local', 'api', 'claude', 'dsh', 'opencode']) {
    const q = translationQueue(
      provider,
      { maximum: 4, concurrency: 2, expected: {} },
      'auto',
      new AbortController().signal,
    )
    const f = capture()
    const task = translateBlocks(deck('AABBCC'), {
      ...f.options,
      concurrency: q.concurrency,
      probe: q.probe,
      schedule: q.schedule,
    })
    await tick()
    assert.equal(f.calls.length, 1)
    f.calls[0].resolve('主题 A')
    await tick()
    assert.equal(Object.keys(f.writes[0]).length, 2)
    assert.deepEqual(
      f.calls.map((x) => x.text.at(-1)),
      ['A', 'B', 'C'],
    )
    f.calls[2].resolve('主题 C')
    f.calls[1].resolve('主题 B')
    await task
    assert.deepEqual(
      Object.keys(f.values)
        .sort()
        .map((k) => f.values[k].at(-1)),
      [...'AABBCC'],
    )
  }
})
test('a failed or different complete envelope is never filled from a sibling answer', async () => {
  const items = deck('AAAABB')
  const seen = [],
    saved = {}
  const blocks = items.flatMap((b, i) => [
    b,
    { ...b, key: b.key + 'x', text: 'Value ' + (i < 3 ? 'one' : 'two') },
  ])
  let once = true
  await translateBlocks(blocks, {
    active: () => true,
    concurrency: 3,
    query: async (text) => {
      seen.push(text)
      if (once) {
        once = false
        return 'missing markers'
      }
      return text.replaceAll('Value', '数值').replaceAll('Study section', '主题')
    },
    write: async (rows) => {
      for (const key in rows) assert(!Object.hasOwn(saved, key))
      Object.assign(saved, rows)
    },
  })
  assert(seen.includes('Study section A') && seen.includes('Value one'))
  for (const b of blocks)
    assert.equal(saved[b.key], b.text.replace('Value', '数值').replace('Study section', '主题'))
})

test('a run larger than one transaction is saved without waiting for unrelated replies', async () => {
  const f = capture()
  const items = deck('A'.repeat(40) + 'BCDE')
  const task = translateBlocks(items, { ...f.options, concurrency: 4 })
  await tick()
  assert.equal(f.calls.length, 4)
  f.calls[0].resolve('主题 A')
  await tick()
  f.cancel()
  for (const call of f.calls) call.resolve('迟到的答案')
  await task
  assert.deepEqual(
    f.writes.map((w) => Object.keys(w).length),
    [32, 8],
  )
  assert(items.slice(0, 40).every((b) => f.values[b.key] === '主题 A'))
  assert.equal(f.calls.filter((c) => c.text.endsWith('A')).length, 1)
})

test('multi-line slide builds use the same request budget across all translation services', async () => {
  const labels = 'ABCDEFGHIJKL'
    .split('')
    .map((id) => id.repeat(12))
    .join('')
  const items = deck(labels).flatMap((b) => [b, { ...b, key: b.key + 'x', text: 'Reading time' }])
  assert.equal(items.length, 288)
  for (const provider of ['codex', 'api', 'claude', 'dsh', 'opencode', 'local']) {
    const f = capture()
    const q = translationQueue(
      provider,
      { concurrency: 4, maximum: 4, expected: {} },
      'four',
      new AbortController().signal,
    )
    const task = translateBlocks(items, {
      ...f.options,
      concurrency: q.concurrency,
      schedule: q.schedule,
    })
    await tick()
    assert.equal(f.calls.length, 4, provider)
    for (let i = 0; i < 12; i++) {
      const req = f.calls[i]
      assert(req, provider)
      req.resolve(req.text.replace('Study section', '主题').replace('Reading time', '阅读时间'))
      await tick()
    }
    await task
    assert.equal(f.calls.length, 12)
    for (const b of items)
      assert.equal(
        f.values[b.key],
        b.text.replace('Study section', '主题').replace('Reading time', '阅读时间'),
      )
  }
})
