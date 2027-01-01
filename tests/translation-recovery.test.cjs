const { test } = require('node:test')
const assert = require('node:assert/strict')
const { setImmediate: tick } = require('node:timers/promises')
const { translateBlocks } = require('../src/translator.js')
const { translationQueue } = require('../src/translation-queue.js')

function page(n = 4, num = 1) {
  return Array.from({ length: n }, (_, i) => ({
    page: num,
    key: num + '-' + i,
    text: 'Observation ' + num + '-' + i,
  }))
}
const reply = (text) => text.replaceAll('Observation', '读数')
const good = (blocks) => Object.fromEntries(blocks.map((b) => [b.key, reply(b.text)]))

test('last malformed response wakes idle slots without losing or replaying validated rows', async () => {
  for (const provider of ['api', 'local', 'codex', 'claude', 'opencode', 'dsh']) {
    const blocks = page(8),
      calls = [],
      out = {}
    let pending = 0,
      peak = 0
    const queue = translationQueue(
      provider,
      { maximum: 2, concurrency: 2, expected: {} },
      'two',
      new AbortController().signal,
    )
    await translateBlocks(blocks, {
      active: () => true,
      concurrency: queue.concurrency,
      schedule: queue.schedule,
      query: (text) =>
        queue.query(async () => {
          calls.push(text)
          peak = Math.max(++pending, peak)
          await tick()
          pending--
          return text.includes('⟦PV3⟧') ? '⟦PV2⟧ B\n⟦PV1⟧ A' : reply(text)
        }),
      write: async (rows) => {
        for (const key in rows) assert(!Object.hasOwn(out, key))
        Object.assign(out, rows)
      },
    })
    assert.equal(peak, 2)
    assert.equal(calls.length, 7)
    assert.equal(new Set(calls).size, 7)
    assert.deepEqual(out, good(blocks))
  }
})

test('automatic probe stays alone through malformed replies, single mode never fans out', async () => {
  for (const concurrency of [1, 4]) {
    const items = page(12),
      out = {}
    let pending = 0,
      peak = 0
    await translateBlocks(items, {
      active: () => true,
      probe: true,
      concurrency,
      query: async (text) => {
        peak = Math.max(++pending, peak)
        if (!Object.keys(out).length) assert.equal(pending, 1)
        await tick()
        pending--
        return text.includes('⟦PV3⟧') ? 'missing' : reply(text)
      },
      write: async (rows) => Object.assign(out, rows),
    })
    assert.deepEqual(out, good(items))
    assert.equal(concurrency === 1 ? peak === 1 : peak > 1, true)
  }
})

test('cancelling one paper drops its unclaimed halves without stalling the other paper', async () => {
  let pending = 0,
    peak = 0
  const run = async (num, stop) => {
    const c = new AbortController()
    const queue = translationQueue('api', { maximum: 2, concurrency: 2, expected: {} }, 'two', c.signal)
    const items = page(8, num),
      out = {}
    await translateBlocks(items, {
      active: () => !c.signal.aborted,
      concurrency: 2,
      schedule: queue.schedule,
      query: (text) =>
        queue.query(async () => {
          peak = Math.max(++pending, peak)
          await tick()
          pending--
          if (stop && text.includes('⟦PV4⟧') && !text.includes('⟦PV5⟧')) c.abort()
          return text.includes('⟦PV3⟧') ? 'bad' : reply(text)
        }),
      write: async (rows) => Object.assign(out, rows),
    })
    assert.deepEqual(out, stop ? {} : good(items))
  }
  await Promise.all([run(1, true), run(2, false)])
  assert.equal(peak, 2)
  assert.equal(pending, 0)
})

test('a transport failure stops new repairs and an in-flight sibling cannot publish late', async () => {
  let calls = 0,
    finish
  const blocked = new Promise((ok) => (finish = ok))
  await assert.rejects(
    translateBlocks(page(), {
      active: () => true,
      concurrency: 2,
      query: async (text) => {
        calls++
        if (calls === 1) return 'bad'
        if (calls === 2) throw Error('disconnect')
        await blocked
        return reply(text)
      },
      write: () => assert.fail('late write'),
    }),
    /disconnect/,
  )
  finish()
  await tick()
  assert.equal(calls, 3)
})

test('a queued repair yields to the page reached while waiting behind another paper', async () => {
  const items = [...page(2, 1), ...page(1, 2), ...page(1, 3)]
  const calls = [],
    out = {}
  let current = 1,
    issued = 0
  const slot = Promise.withResolvers()
  const second = Promise.withResolvers()
  const task = translateBlocks(items, {
    active: () => true,
    concurrency: 2,
    priority: () => ({ page: current }),
    schedule: async (run) => {
      if (++issued === 3) await slot.promise
      return run()
    },
    query: async (text) => {
      calls.push(text)
      if (calls.length === 1) return 'missing'
      if (calls.length === 2) await second.promise
      return reply(text)
    },
    write: async (rows) => {
      for (const key in rows) assert(!Object.hasOwn(out, key))
      Object.assign(out, rows)
    },
  })
  await tick()
  assert.equal(issued, 3)
  assert.equal(calls.length, 2)
  current = 3
  slot.resolve()
  await tick()
  second.resolve()
  await task
  assert.equal(calls[2], 'Observation 3-0')
  assert.equal(calls.length, 5)
  assert.deepEqual(out, good(items))
})

test('repeated pages committed before a reserved slot runs cannot be taken twice', async () => {
  const items = Array.from({ length: 8 }, (_, i) => ({ ...page(1, i + 1)[0], text: 'Repeated title' }))
  const out = {}
  let slots = 0,
    calls = 0
  await translateBlocks(items, {
    active: () => true,
    concurrency: 4,
    schedule: async (run) => {
      if (++slots > 1) await tick()
      return run()
    },
    query: async () => {
      calls++
      return '重复标题'
    },
    write: async (rows) => {
      for (const key in rows) assert(!Object.hasOwn(out, key))
      Object.assign(out, rows)
    },
  })
  assert.equal(calls, 1)
  assert.equal(slots, 4)
  assert.deepEqual(out, Object.fromEntries(items.map(({ key }) => [key, '重复标题'])))
})
