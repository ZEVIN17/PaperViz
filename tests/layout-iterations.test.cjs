const test = require('node:test')
const assert = require('node:assert/strict')
const { nearbyRuns } = require('../src/page-geometry.js')
const { typeset, typography } = require('../src/typeset.js')
const { pageLabels, destinationFor } = require('../src/page-labels.js')
const { mountLinks } = require('../src/pdf-links.js')

test('adjacent cell queries can reorder their results without changing the next band or another page', () => {
  const page = (key) => ({
    runs: [
      { key, y: 20, size: 10 },
      { key: '2', y: 30, size: 8 },
      { key: '3', y: 128, size: 8 },
    ],
  })
  const a = page('A'),
    b = page('B')
  const first = nearbyRuns(a, 18, 32)
  first.reverse().pop()
  const keys = (g, t = 18) => nearbyRuns(g, t, t + 14).map((r) => r.key)
  assert.deepEqual(keys(a), ['A', '2'])
  assert.deepEqual(keys(b), ['B', '2'])
  assert.deepEqual(keys(a, 123), ['3'])
  assert.deepEqual(keys(a), ['A', '2'])
})

function stub(t, key, value) {
  const before = Object.getOwnPropertyDescriptor(globalThis, key)
  globalThis[key] = value
  t.after(() => (before ? Object.defineProperty(globalThis, key, before) : delete globalThis[key]))
}
test('repeated paragraph fits respect changed text, typeface, line width, image obstacles and the reader', (t) => {
  let unit = 100
  stub(t, 'document', {
    createElement: () => ({
      getContext: () => ({
        font: '',
        measureText(s) {
          return { width: s.length * unit * (this.font.includes('600') ? 1.42 : 1) }
        },
      }),
    }),
  })
  const measure = typography()
  function fit(index, bold = false, text = '表中列出校准结果。', width = 60, obstacles = []) {
    const block = { text: 'Source' }
    const rows = [30, 42, 54].map((y, j) => ({
      y,
      size: 10,
      x: 20,
      end: 20 + width,
      bold,
      key: 'Source',
      operator: j,
      line: j,
    }))
    const g = { width: 300, height: 120, runs: rows, obstacles }
    const page = { num: 1, blocks: [block], translations: [text] }
    return typeset(page, g, index, [{ index: 0, block, rows, runs: rows, supported: true }])
  }
  for (const options of [
    [],
    [true],
    [false, '图 1 的数值稍高。', 30],
    [false, undefined, 60, [{ x: 18, y: 15, w: 150, h: 15 }]],
    [],
  ]) {
    assert.deepEqual(fit(measure, ...options), fit(typography(), ...options))
  }
  const old = fit(measure)
  unit = 160
  const reader = typography()
  assert.notDeepEqual(fit(reader), old)
  for (let i = 0; i < 24100; i++) measure(String(i), { family: 'serif' })
  assert.deepEqual(fit(measure), fit(reader))
})

test('fast inferred labels still reject ambiguous destinations and distinguish explicit alternate labels', () => {
  const pages = Array.from({ length: 75 }, (_, i) => ({
    blocks: [{ text: String(i + 12345), x: 0.48, y: 0.95 }],
  }))
  const declared = pages.map((_, i) => (i === 12 ? '12345' : 'A' + i))
  const index = pageLabels(pages, declared)
  assert.equal(destinationFor('#12345', 75, index), null)
  assert.equal(destinationFor('#12346', 75, index), 2)
  for (const key of ['#12346.0', '#012346', '#12346e0', '#12344', '#１２３４６'])
    assert.equal(destinationFor(key, 75, index), null)
  assert.equal(destinationFor('A3', 75, index), 4)
  assert.equal(destinationFor('iv', 2, { labels: ['A', 'B'], alternate: ['iii', 'iv'] }), 2)
})

test('inferred labels stay immutable in either slot without freezing the source records', () => {
  const pages = [101, 102, 103, 104].map((n) => ({ blocks: [{ text: String(n), x: 0.48, y: 0.95 }] }))
  const declared = ['i', 'ii', 'iii', 'iv']
  for (const index of [
    pageLabels(pages),
    pageLabels(pages, declared),
    pageLabels(pages, ['1', '2', '1', '2']),
  ]) {
    const inferred = index.inferred ? index.labels : index.alternate
    assert(Object.isFrozen(inferred))
    assert.equal(Reflect.set(inferred, 1, '101'), false)
    assert.throws(() => inferred.splice(1, 1), TypeError)
    assert.equal(destinationFor('#102', 4, index), 2)
  }
  declared.push('v')
  pages[1].blocks[0].text = '101'
  assert.equal(declared.length, 5)
  assert.equal(pageLabels(pages), null)
})

test('PDF links keep their original hit priority and never share page targets across documents', async (t) => {
  stub(t, 'document', {
    documentElement: { lang: 'en' },
    createElement: () => ({
      setAttribute() {},
      dataset: {},
      style: {},
      classList: { add() {}, remove() {} },
    }),
  })
  stub(t, 'getSelection', () => ({ isCollapsed: true }))
  const view = { width: 640, height: 640, convertToViewportPoint: (x, y) => [x, y] }
  const named = (rect) => ({ subtype: 'Link', dest: 'intro', rect })
  for (const pageNumber of [3, 9]) {
    let calls = 0,
      misses = 0
    const pdf = {
      numPages: 10,
      cachedPageNumber: (r) => (r.num === 1 ? pageNumber : null),
      async getPageIndex() {
        misses++
        return 6
      },
      async getDestination() {
        if (++calls === 1) throw Error('transient')
        return [{ num: 1, gen: 0 }]
      },
    }
    const filler = Array.from({ length: 35 }, (_, i) => named([100, 180 + 10 * i, 160, 190 + 10 * i]))
    const annotations = [
      named([1, 1, 9, 9]),
      named([10, 10, 70, 20]),
      { subtype: 'Link', dest: [{ num: 2, gen: 0 }], rect: [50, 10, 100, 20] },
      ...filler,
      { ...named([40, 10, 50, 20]), action: 'Print' },
      { ...named([10, 10, 15, 20]), url: 'https://example.invalid/' },
    ]
    const p = { pageNumber: 1, getAnnotations: async () => annotations }
    const buttons = [],
      listeners = {},
      navigated = []
    const surface = {
      append: (b) => buttons.push(b),
      classList: { toggle() {} },
      getBoundingClientRect: () => ({ x: 0, y: 0, width: 1280, height: 1280 }),
      addEventListener: (event, callback) => {
        listeners[event] = callback
      },
    }
    const session = { surface }
    await mountLinks(pdf, p, view, session, { current: (n) => navigated.push(n) })
    assert.equal(calls, 2)
    assert.equal(misses, 1)
    assert.equal(buttons.length, 37)
    const point = (x, y) => ({ clientX: 2 * x, clientY: 2 * y })
    listeners.pointermove(point(85, 15))
    listeners.click(point(85, 15))
    listeners.click(point(55, 20))
    listeners.click(point(10, 10))
    session.closed = true
    listeners.click(point(55, 15))
    assert.deepEqual(navigated, [7, pageNumber, pageNumber])
  }
})
