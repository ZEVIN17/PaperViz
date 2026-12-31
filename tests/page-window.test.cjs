'use strict'
const { pageWindow } = require('../src/page-window.js')
const assert = require('node:assert/strict')
const test = require('node:test')
function slots(heights) {
  let top = 18
  return heights.map((h) => {
    const slot = { top, h }
    top += h + 18
    return slot
  })
}
test('every sheet intersecting a viewport is present across mixed orientations, including edge offsets', () => {
  let oldMisses = 0,
    newMisses = 0,
    positions = 0
  for (const height of [172, 447, 718, 888, 1228, 1920]) {
    for (const width of [250, 396, 930, 2410]) {
      const heights = Array.from(
        { length: 91 },
        (_, i) => width * [0.14, 0.27, 0.56, 0.7, 1.4, 0.42, 0.2, 1.19, 0.09][i % 9],
      )
      const pages = slots(heights)
      const end = pages.at(-1).top + pages.at(-1).h + 24 - height
      for (let top = 0; top < end; top += 17.75) {
        const probe = top + 18 + Math.min(100, height * 0.15)
        const page = pages.findLastIndex((r) => r.top <= probe) + 1
        const [start, stop] = pageWindow(pages, page, height)
        positions++
        assert(start >= 0 && stop <= pages.length && start < stop)
        pages.forEach(({ top: y, h }, i) => {
          if (y + h <= top || y >= top + height) return
          if (i < Math.max(0, page - 3) || i >= page + 2) oldMisses++
          if (i < start || i >= stop) newMisses++
        })
      }
    }
  }
  console.log({ positions, oldMisses, newMisses })
  assert(oldMisses > 1000)
  assert.equal(newMisses, 0)
})
test('a two-page return remains hot without materializing a distant chapter', () => {
  const pages = slots(new Array(400).fill(1240))
  assert.deepEqual(pageWindow([], 1, 500), [0, 0])
  assert.deepEqual(pageWindow(pages, 1, 718), [0, 3])
  assert.deepEqual(pageWindow(pages, 200, 718, 198), [197, 201])
  assert.deepEqual(pageWindow(pages, 200, 718, 334), [198, 201])
  assert.deepEqual(pageWindow(pages, 400, 718, 1), [397, 400])
  assert.deepEqual(pageWindow(pages.slice(0, 1), 1, 718), [0, 1])
})
test('Anticipate sustained motion within a finite pixel budget, retaining both normal neighbours', () => {
  const { lookAhead, extendWindow } = require('../src/page-window.js')
  const pages = Array(9).fill({ width: 600, height: 800 })
  const offsets = slots(pages.map(() => 1240))
  const move = (delta, elapsed, ratio = 2) =>
    extendWindow([3, 6], lookAhead(delta, elapsed), pages, offsets, 930, ratio)
  assert.deepEqual(move(120, 8), [3, 6])
  assert.deepEqual(move(-288, 8), [2, 6])
  assert.deepEqual(move(600, 8), [3, 8])
  assert.deepEqual(move(-600, 8), [1, 6])
  assert.deepEqual(move(600, 130), [3, 6])
  assert.deepEqual(move(600, 8, 3), [3, 6])
  pages[7] = null
  assert.deepEqual(move(600, 8), [3, 7])
  pages[6] = null
  assert.deepEqual(move(600, 8), [3, 6])
})
