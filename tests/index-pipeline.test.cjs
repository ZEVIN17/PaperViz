const test = require('node:test')
const assert = require('node:assert/strict')
const { registerHooks } = require('node:module')
const { setImmediate: tick } = require('node:timers/promises')

// Load the renderer's actual scheduler, with only PDF.js and Electron replaced.
const hooks = registerHooks({
  resolve(name, context, next) {
    const stub =
      name === './Pdf'
        ? 'export const openPdf = null, extract = (doc, num) => doc.extract(num)'
        : name === './ui'
          ? 'export const call = (op, {id, ...body}) => id(op, body)'
          : null
    if (stub) return { url: 'data:text/javascript,' + encodeURIComponent(stub), shortCircuit: true }
    return next(name, context)
  },
})
const { indexPages } = require('../src/indexer.js')
hooks.deregister()

function fixture(n, { missingOnly = false, fail, cached = [] } = {}) {
  const requests = new Map()
  const commits = [],
    snapshots = [],
    errors = []
  let closed = false,
    paused = false
  const cache = Array(n).fill(null)
  for (const row of cached) cache[row.num - 1] = row
  const run = indexPages({
    id: async (op, body) => {
      const nums = body.items?.map((p) => p.num) ?? [body.num]
      commits.push([op, nums, body.missingOnly])
      if (fail?.(nums)) throw Error('commit')
    },
    doc: {
      numPages: n,
      extract(num) {
        assert(!requests.has(num))
        const gate = Promise.withResolvers()
        requests.set(num, gate)
        return gate.promise
      },
    },
    cache,
    missingOnly,
    alive: () => !closed,
    paused: () => paused,
    progress: (rows) => snapshots.push(rows),
    error: (num, e) => errors.push([num, e.message]),
  })
  return {
    requests,
    commits,
    cache,
    snapshots,
    errors,
    run,
    close: () => (closed = true),
    pause: () => (paused = true),
    async finish(num) {
      requests.get(num).resolve({ body: 'Page ' + num, blocks: [] })
      await tick()
    },
  }
}

test('first two pages publish individually, then a single lookahead preserves commit order', async () => {
  const f = fixture(15)
  assert.deepEqual([...f.requests.keys()], [1])
  await f.finish(1)
  assert.deepEqual([...f.requests.keys()], [1, 2])
  await f.finish(2)
  assert.deepEqual([...f.requests.keys()], [1, 2, 3, 4])
  await f.finish(4)
  assert.equal(f.requests.size, 4)
  assert.equal(f.snapshots.length, 2)
  await f.finish(3)
  for (let n = 5; n <= 15; n++) await f.finish(n)
  assert.deepEqual(await f.run, [])
  assert.deepEqual(
    f.snapshots.map((a) => a.filter(Boolean).length),
    [1, 2, 14, 15],
  )
  assert.deepEqual(
    f.commits.map((c) => c[1]),
    [[1], [2], Array.from({ length: 12 }, (_, i) => i + 3), [15]],
  )
  assert.equal(f.errors.length, 0)
})

test('pause drains the current page only, closure discards outstanding text and late failures', async () => {
  for (const stop of ['pause', 'close']) {
    const f = fixture(7)
    await f.finish(1)
    await f.finish(2)
    f[stop]()
    await f.finish(3)
    assert.deepEqual(await f.run, [])
    f.requests.get(4).reject(Error('destroyed'))
    await tick()
    assert.equal(f.requests.size, 4)
    assert.deepEqual(
      f.cache.filter(Boolean).map((p) => p.num),
      stop === 'pause' ? [1, 2, 3] : [1, 2],
    )
    assert.equal(f.errors.length, 0)
    assert.equal(f.snapshots.length, stop === 'pause' ? 3 : 2)
  }
})

test('early rejection waits for its source turn and a new OCR page supersedes a pending read', async () => {
  const old = { num: 6, ocrVersion: 'existing' }
  const f = fixture(7, { cached: [old] })
  await f.finish(1)
  await f.finish(2)
  f.requests.get(4).reject(Error('broken'))
  await tick()
  assert.equal(f.errors.length, 0)
  await f.finish(3)
  assert.deepEqual(f.errors, [[4, 'broken']])
  assert(!f.requests.has(6))
  const row = { num: 5, ocrVersion: 'replacement' }
  f.cache[4] = row
  await f.finish(5)
  await f.finish(7)
  assert.deepEqual(await f.run, [4])
  assert.equal(f.cache[4], row)
  assert.equal(f.cache[5], old)
  assert.deepEqual(
    f.commits.map((c) => c[1]),
    [[1], [2], [3, 7]],
  )
})

test('an OCR replacement skips its in-flight preview without shifting the next source key', async () => {
  const f = fixture(5)
  await f.finish(1)
  await f.finish(2)
  const ocr = { num: 4, ocrVersion: 'new', body: 'Recognized' }
  f.cache[3] = ocr
  await f.finish(3)
  await f.finish(5)
  assert.deepEqual(await f.run, [])
  await f.finish(4)
  assert.equal(f.cache[3], ocr)
  assert.equal(f.cache[4].body, 'Page 5')
  assert.deepEqual(f.commits.at(-1)[1], [3, 5])
})

test('handoff falls back to per-page inserts while preserving missingOnly and reporting gaps', async () => {
  const f = fixture(5, { missingOnly: true, fail: (nums) => nums.includes(4) })
  for (let n = 1; n <= 5; n++) await f.finish(n)
  assert.deepEqual(await f.run, [4])
  assert.deepEqual(f.errors, [[4, 'commit']])
  assert.deepEqual(
    f.commits.map((c) => c[1]),
    [[1], [2], [3, 4, 5], [3], [4], [5]],
  )
  assert(f.commits.every(([op, nums, missing]) => op === 'indexBatch' && missing))
  assert.deepEqual(
    f.snapshots
      .at(-1)
      .filter(Boolean)
      .map((p) => p.num),
    [1, 2, 3, 5],
  )
})
