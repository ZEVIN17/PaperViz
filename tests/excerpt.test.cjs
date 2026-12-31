'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { locator } = require('../desktop/excerpt.cjs')
const line = (r) => r.left + r.match + r.right
test('Keep the qualification in the CC0 example without changing assistant evidence', () => {
  const text =
    'A return anchor marks the sentence a reader left before inspecting a figure. We compare it with a page number in a simulated reading task (see Fig. 1). Faster returns alone cannot establish better comprehension.'
  const raw = locator('return anchor')(text, [])
  const result = locator('return anchor', true)(text, [])
  assert.equal(line(result), text)
  assert.equal(raw.right.length, 161)
  assert.match(raw.right, /ca…$/)
  console.log({ fixed: line(raw), local: line(result) })
})
test('Finish a Chinese conclusion and a significance test, keeping decimals, quotes and the word intact', () => {
  const sample = 'μ₀ ' + '甲'.repeat(159)
  for (const suffix of [
    '并不显著。”',
    ' p < 0.05. ',
    ' estimate (Δ = 1.12). ',
    ' reported no difference! ',
  ]) {
    const full = sample + suffix + '另外的段落'.repeat(20)
    const piece = locator('μ₀ ', true)(full, [])
    assert.equal(line(piece), sample + suffix.trimEnd() + '…')
  }
})
test('No lost matched text or invented content at mixed Unicode boundaries. Local context only expands.', () => {
  let max = 0
  for (let i = 0; i < 370; i++) {
    const pre = '第一句。The result is 3.14 ± 0.3 s. ' + '🌱'.repeat(i)
    const match = 'x'.repeat(180)
    const post = '界🫚'.repeat(370 - i) + ' end.'
    const body = pre + match + post
    const a = locator(match)(body, [])
    const b = locator(match, true)(body, [])
    assert(line(b).isWellFormed())
    assert(line(b).length <= 512)
    assert.equal(b.match, match)
    const raw = (r) => line(r).replace(/^…|…$/g, '')
    assert(body.includes(raw(b)))
    assert(raw(b).includes(raw(a)))
    max = Math.max(max, line(b).length)
  }
  console.log('Maximum UTF16 units in sweep', max)
})
