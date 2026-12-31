const { test } = require('node:test')
const assert = require('node:assert/strict')
test('Table checks retain decimal precision, signs and percentage point semantics', async () => {
  const { subtract, decimal, measurements } = await import('../src/measure.js')
  assert.deepEqual(subtract('86.70', '88.9'), { text: '−2.20', points: false })
  assert.deepEqual(subtract('1.20%', '−0.10%'), { text: '1.30', points: true })
  assert.equal(subtract('3%', '5'), null)
  for (const t of ['4.5k', '12/9', '1.2 ± 0.2', '1,000', '4 − 0', '2026-12', '1e3', '4kg'])
    assert.equal(decimal(t), null)
  const lines = [
    { x: 0.1, y: 0.2, w: 0.03, bottom: 0.215, text: '41' },
    { x: 0.1, y: 0.3, w: 0.03, bottom: 0.315, text: '20' },
    { x: 0.5, y: 0.5, w: 0.03, bottom: 0.52, text: '9' },
  ]
  const item = { kind: 'table', area: { x: 0, y: 0, w: 1, h: 1 }, lines }
  assert.equal(measurements(item).length, 2)
  assert.deepEqual(measurements({ ...item, kind: 'fig' }), [])
})
