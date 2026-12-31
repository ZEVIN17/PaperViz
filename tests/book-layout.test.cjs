'use strict'
const { metrics, windowFor, place, destination } = require('../src/book-layout.js')
const test = require('node:test'),
  assert = require('node:assert/strict')
test('an overscanned shelf covers every visible row at narrow, enlarged, wide and bottom-edge offsets', () => {
  for (const list of [false, true]) {
    for (const [width, em, columns, gap] of [
      [636, 15, 3, 18],
      [871.5, 20, 4, 18],
      [1390, 15, 7, 28],
    ]) {
      const count = 5003,
        viewport = 730
      const l = metrics({ count, list, width, em, gap: list ? 4 : gap, columns })
      const stride = l.across
      assert.equal(place(l, count - 1).top + l.height, l.extent)
      assert(Math.abs(place(l, stride - 1).left + l.span - width) < 0.01)
      let reached = 0
      for (let y = -381; y < l.extent; y += 203) {
        const { start, end } = windowFor(l, y, viewport, count)
        assert(start <= reached && end <= count && end - start < 140)
        assert(place(l, start).top <= Math.max(0, y))
        assert(end === count || place(l, end).top >= y + viewport)
        reached = end
      }
      assert.equal(reached, count)
      assert.equal(destination(0, count, l, 'End', viewport), count - 1)
      assert.equal(destination(count - 1, count, l, 'Home', viewport), 0)
      assert.equal(
        destination(count - 3, count, l, 'ArrowDown', viewport),
        Math.min(count - 1, count - 3 + l.across),
      )
    }
  }
})
