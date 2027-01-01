const test = require('node:test')
const assert = require('node:assert/strict')
const { PDFDocument, PDFName, decodePDFRawStream } = require('pdf-lib')
const { createRecognizer } = require('../src/ocr.js')
const { plate } = require('../src/pdf-ink.js')
const { plateSession } = require('../src/page-images.js')
const { createPreviewLoader } = require('../src/vision-preview.js')

function clock() {
  const jobs = new Set()
  return {
    setTimeout(fn) {
      jobs.add(fn)
      return fn
    },
    clearTimeout(fn) {
      jobs.delete(fn)
    },
    expire() {
      for (const fn of jobs) fn()
    },
    pending: () => jobs.size,
  }
}
function temporary(bytes = 500) {
  const item = { bytes, uses: 0, closed: 0 }
  item.page = {
    objs: new Map(),
    commonObjs: new Map([['font', { loadedName: 'Helvetica', isType3Font: false }]]),
    cleanup: () => true,
  }
  item.doc = {
    getPage: async () => item.page,
    loadingTask: {
      async destroy() {
        item.closed++
      },
    },
  }
  return item
}
test('a completed plate is exclusive to its mounted sheet, idle timeout and use limit', async () => {
  const timer = clock(),
    session = plateSession(timer),
    alternate = plateSession(timer)
  const first = temporary(),
    second = temporary()
  let cleaned = 0
  first.page.cleanup = () => ++cleaned > 0
  await session.release(first, true, first.page)
  assert.equal(cleaned, 1)
  assert.equal(alternate.take(), undefined)
  assert.equal(session.take(), first)
  assert.equal(session.take(), undefined)
  timer.expire()
  assert.equal(first.closed, 0)
  await session.release(first, true)
  await session.release(second, true)
  assert.equal(first.closed, 1)
  for (let i = 0; i < 5; i++) {
    const entry = session.take()
    assert.equal(entry, second)
    await session.release(entry, true)
  }
  assert.equal(timer.pending(), 0)
  assert.equal(second.closed, 1)
  const idle = temporary()
  await session.release(idle, true)
  timer.expire()
  assert.equal(idle.closed, 1)
  assert.equal(session.take(), undefined)
})
test('a small compressed plate cannot retain a decoded image or an unverified cache', async () => {
  const timer = clock(),
    session = plateSession(timer)
  for (const patch of [
    { objs: new Map([['image', { dataLen: 44_880_000 }]]) },
    { commonObjs: new Map([['image', { bitmap: {} }]]) },
    { commonObjs: new Map([['type3', { loadedName: 'special', charProcOperatorList: new Map() }]]) },
    { objs: undefined },
    { commonObjs: {} },
    { cleanup: () => false },
    { cleanup: undefined },
  ]) {
    const item = temporary(15_613)
    Object.assign(item.page, patch)
    await session.release(item, true, item.page)
    assert.equal(item.closed, 1)
    assert.equal(session.take(), undefined)
    assert.equal(timer.pending(), 0)
  }
})
test('closing a sheet during inspection cannot return a late or failed plate to the session', async () => {
  const timer = clock(),
    session = plateSession(timer)
  for (const fail of [false, true]) {
    const item = temporary()
    const pending = Promise.withResolvers()
    item.doc.getPage = () => pending.promise
    const done = session.release(item, true)
    if (fail) pending.reject(Error('Page unavailable'))
    else {
      session.clear()
      pending.resolve(item.page)
    }
    await done
    assert.equal(item.closed, 1)
    assert.equal(session.take(), undefined)
    assert.equal(timer.pending(), 0)
  }
})
test('cancelled, heavy and unmounted plates are released without reuse', async () => {
  const timer = clock(),
    session = plateSession(timer)
  for (const [size, ready] of [
    [100, false],
    [1024 * 1024 + 1, true],
    [NaN, true],
    [0, true],
  ]) {
    const entry = temporary(size)
    await session.release(entry, ready)
    assert.equal(session.take(), undefined)
    assert.equal(entry.closed, 1)
  }
  const entry = temporary()
  await session.release(entry, true)
  session.clear()
  timer.expire()
  assert.equal(entry.closed, 1)
  assert.equal(timer.pending(), 0)
})
test('changing a cell mask while the source is opening keeps independent vector results', async () => {
  const doc = await PDFDocument.create()
  const p = doc.addPage([150, 130])
  const input = doc.context.flateStream('BT [(Sample)-2048(91.25)] TJ ET')
  p.node.set(PDFName.of('Contents'), doc.context.register(input))
  const source = Promise.withResolvers()
  const pdf = { getData: () => source.promise }
  const geometry = {
    runs: [
      {
        operator: 7,
        supported: true,
        advance: -12048,
        cells: [{ space: -2048, advance: -6000 }, { advance: -4000 }],
      },
    ],
  }
  const cells = new Set([0])
  const layout = { geometry, hidden: new Set([7]), partial: new Map([[7, cells]]) }
  const first = plate(pdf, 1, layout)
  cells.clear()
  cells.add(1)
  const second = plate(pdf, 1, layout)
  cells.clear()
  layout.hidden.clear()
  source.resolve(await doc.save())
  async function text(value) {
    const copy = await PDFDocument.load(await value)
    return new TextDecoder().decode(decodePDFRawStream(copy.getPage(0).node.Contents()).decode())
  }
  assert.equal(await text(first), 'BT [ -6000 -2048(91.25)] TJ ET')
  assert.equal(await text(second), 'BT [(Sample)-2048 -4000 ] TJ ET')
})
test('figure history stays per PDF, counts full canvases, and discards oversized previews', async () => {
  function reader(key) {
    const renders = []
    const preview = createPreviewLoader({
      backtrack: true,
      async render(page) {
        renders.push(page)
        return { width: page === 9 ? 4000 : 1400, height: 1400, toDataURL: () => key + page }
      },
      geometry: async () => [],
      decode: async () => {},
    })
    return {
      renders,
      clear: preview.clear,
      load: async (page) => (await preview.load({ page }, () => true)).image,
    }
  }
  const a = reader('a'),
    b = reader('b')
  for (const n of [1, 2, 3, 1, 2, 3]) assert.equal(await a.load(n), 'a' + n)
  assert.deepEqual(a.renders, [1, 2, 3])
  assert.equal(await b.load(1), 'b1')
  for (const n of [4, 1, 9, 2, 9]) await a.load(n)
  assert.deepEqual(a.renders, [1, 2, 3, 4, 1, 9, 2, 9])
  a.clear()
  await a.load(9)
  assert.equal(a.renders.length, 9)
})
test('an old figure cannot repopulate history after clear, even if decoding completes late', async () => {
  const pending = Promise.withResolvers(),
    started = Promise.withResolvers()
  let renders = 0
  const tool = createPreviewLoader({
    backtrack: true,
    geometry: async () => [],
    render: async () => ({ width: 160, height: 120, toDataURL: () => String(++renders) }),
    decode: async (url) => {
      if (url === '1') {
        started.resolve()
        await pending.promise
      }
    },
  })
  const first = tool.load({ page: 1 }, () => true)
  await started.promise
  tool.clear()
  const second = await tool.load({ page: 1 }, () => true)
  pending.resolve()
  assert.equal(await first, undefined)
  await tool.load({ page: 2 }, () => true)
  assert.equal((await tool.load({ page: 1 }, () => true)).image, second.image)
  assert.equal(renders, 3)
})
test('opaque scan transport preserves the cutoff byte for byte, including odd widths', async (t) => {
  const width = 33,
    height = 32,
    size = width * height
  const pdf = { getPage: async () => ({ getViewport: () => ({ width, height }) }) }
  let canvas, delivered, changed
  const recognizer = createRecognizer({
    portable: true,
    renderImage: async () => canvas,
    freeCanvas: () => {},
    load: async () => ({
      terminate() {},
      async setParameters() {},
      async recognize(input) {
        delivered = input
        return { data: { text: 'Ok', confidence: 95 } }
      },
    }),
  })
  t.after(recognizer.dispose)
  for (const mode of ['opaque', 'alpha', 'shaded']) {
    const data = new Uint8ClampedArray(size * 4).fill(255)
    for (let i = 0; i < size; i++)
      data[4 * i + 1] = mode === 'shaded' ? 175 : i % 16 === 0 && i >= 80 ? 255 : i % 256
    if (mode === 'alpha') data[data.length - 1] = 191
    const expected = Uint8Array.from({ length: size }, (_, i) => (data[4 * i + 1] < 190 ? 0 : 255))
    changed = false
    canvas = {
      width,
      height,
      getContext: () => ({
        getImageData: () => ({ data }),
        putImageData: () => {
          changed = true
        },
      }),
    }
    await recognizer.recognize(pdf, 1, {})
    if (mode === 'opaque') {
      const header = new TextEncoder().encode('P5\n33 32\n255\n')
      assert.deepEqual(delivered.slice(0, header.length), header)
      assert.deepEqual(delivered.slice(header.length), expected)
      assert.equal(changed, false)
    } else {
      assert.equal(delivered, canvas)
      assert.equal(changed, mode === 'alpha')
      if (mode === 'alpha') assert.equal(data.at(-1), 191)
      else assert.equal(data[1], 175)
    }
  }
})
