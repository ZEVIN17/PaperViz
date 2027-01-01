const test = require('node:test')
const assert = require('node:assert/strict')
const { editionIndex, editionProjection } = require('../src/translation-session.js')
const { translateBlocks } = require('../src/translator.js')

function fixture(texts) {
  const blocks = texts.map((text, i) => ({ text, key: 'zh-1-' + i, page: 1 }))
  const project = editionProjection(new Map([[1, blocks]]))
  const read = (items = {}) => project(editionIndex({ items }))
  return { blocks, read }
}

test('65 locally preserved rows cannot advance a new translation before prose is saved', async () => {
  const { blocks, read } = fixture([...Array(65).fill('42'), ...Array(35).fill('Read this.')])
  const saved = {}
  const check = () => {
    const { count, progress } = read(saved)
    assert.equal(count, 65)
    assert.deepEqual(progress, { kept: 65, done: 0, total: 350, percent: 0 })
  }
  assert.equal(read().progress.percent, 0)
  let active = true
  await translateBlocks(blocks, {
    active: () => active,
    query: async () => {
      check()
      active = false
    },
    write: async (delta) => Object.assign(saved, delta),
  })
  check()
  assert.equal(active, false)
})

test('count translated source characters, with stable credit across restarts and out-of-order saves', () => {
  const { read } = fixture(['x = 4', 'A long paragraph.', 'Hi🌙'])
  const items = { 'zh-1-0': 'x = 4', 'zh-1-2': '你好' }
  assert.deepEqual(read(items).progress, { kept: 1, done: 3, total: 20, percent: 15 })
  assert.deepEqual(read({ ...items }).progress, read(items).progress)
  assert.equal(read({ ...items, 'zh-1-1': '长段落' }).progress.percent, 100)
  assert.equal(read().progress.percent, 0)
})

test('a final short gap prevents 100%, including papers containing only preserved text', () => {
  const long = 'A'.repeat(1000)
  assert.equal(fixture([long, 'x']).read({ 'zh-1-0': '译文' }).progress.percent, 99)
  assert.deepEqual(fixture(['42']).read({ 'zh-1-0': '42' }).progress, {
    kept: 1,
    done: 0,
    total: 0,
    percent: 100,
  })
  assert.equal(fixture([]).read().progress.percent, 0)
})
