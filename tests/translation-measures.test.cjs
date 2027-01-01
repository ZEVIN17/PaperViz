const test = require('node:test')
const assert = require('node:assert/strict')
const { firstPageRequest, translateBlocks } = require('../src/translator.js')

function cells(values, ocrActive = false) {
  return values.map((text, index) => ({ text, key: 'k' + index, page: 1, ocrActive }))
}

test('batches of abbreviated measurements retain all digits and spacing without a model round trip', async () => {
  const raw = [
    '12 s',
    '7 s',
    '500 ms',
    ' .65 mV ',
    '+35.0 °C',
    '−1.13e−5 μm',
    '17\u202fmW',
    '1.00 MW',
    '40\u00a0Hz',
    '3.2 kg',
    '90 kPa',
    '15 μs',
    '2.70 mmol',
    '250 µL',
    '-10 dB',
  ]
  const items = cells(raw)
  const writes = []
  assert.equal(firstPageRequest(items), undefined)
  await translateBlocks(items, {
    active: () => true,
    query: () => assert.fail('unnecessary transmission'),
    write: async (data) => writes.push(data),
  })
  assert.deepEqual(writes, [Object.fromEntries(items.map(({ key, text }) => [key, text]))])
})

test('a number in prose, an ambiguous abbreviation and a full word are still translated', () => {
  for (const text of [
    '12 seconds',
    '12 秒',
    '1 min',
    '3 pm',
    '5 in',
    '1 A',
    '2 h',
    '4 us',
    '1 as',
    '3 a',
    '9 S',
    '7 Ms',
    '12s',
    '12 s.',
    '12 s later',
    'See 12 s',
    'Label 5 ms',
    '1.2.3 ms',
    '10,00 ms',
    '2\ns',
    '7 s\n8 s',
    '2 ms / second',
  ]) {
    assert.deepEqual(firstPageRequest(cells([text])), { text, passages: 1 }, text)
  }
  assert.deepEqual(firstPageRequest(cells(['12 s'], true)), { text: '12 s', passages: 1 })
})

test('mixed table headers and values stay on the same keys in both the early and full plans', async () => {
  const rows = cells(['Group', '12 s', '7 s', 'Mean time'])
  const ocr = { ...rows[1], key: 'k4', ocrActive: true }
  const source = [...rows, ocr]
  const wire = firstPageRequest(source)
  assert.deepEqual(wire, {
    text: '⟦PV1⟧ Group\n⟦PV2⟧ 12 s\n⟦PV3⟧ 7 s\n⟦PV4⟧ Mean time\n⟦PV5⟧ 12 s',
    passages: 5,
  })
  const saved = {}
  await translateBlocks(source, {
    active: () => true,
    query: async (text, passages) => {
      assert.deepEqual({ text, passages }, wire)
      return '⟦PV1⟧ 组别\n⟦PV2⟧ 12 s\n⟦PV3⟧ 7 s\n⟦PV4⟧ 平均时间\n⟦PV5⟧ 12 秒'
    },
    write: async (data) => Object.assign(saved, data),
  })
  assert.deepEqual(saved, { k0: '组别', k1: '12 s', k2: '7 s', k3: '平均时间', k4: '12 秒' })
})
