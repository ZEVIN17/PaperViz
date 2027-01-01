const { test } = require('node:test')
const assert = require('node:assert/strict')
const { translateBlocks } = require('../src/translator.js')

test('retain table units and short labels that disambiguate the surrounding passages', async () => {
  const pages = [
    ['Lead', '5 mg'],
    ['Lead', '5 mV'],
    ['Ctrl A', 'Enrolled participants'],
  ]
  const items = pages.flatMap((page, i) => page.map((text, j) => ({ text, page: i + 1, key: 'k' + i + j })))
  const saved = {}
  const calls = []
  await translateBlocks(items, {
    active: () => true,
    query: async (text) => {
      calls.push(text)
      return text.replace('Lead', text.includes('mV') ? '导联' : '铅').replace('Ctrl A', '对照组 A')
    },
    write: async (rows) => Object.assign(saved, rows),
  })
  assert.equal(calls.length, 3)
  assert.equal(saved.k00, '铅')
  assert.equal(saved.k10, '导联')
  assert.equal(saved.k20, '对照组 A')
  assert.equal(saved.k01, '5 mg')
  assert.equal(saved.k11, '5 mV')
})
