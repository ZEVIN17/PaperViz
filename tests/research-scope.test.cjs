const { test } = require('node:test')
const assert = require('node:assert/strict')
const { scope } = require('../src/evidence.js')

const cases = {
  joint: [
    'Both components changed in Fig. 1. No isolated effect is known.',
    'We jointly removed both modules.',
    'Table 6 shows a combined ablation.',
    'The comparison changes the entire return mechanism.',
    '图 2 同时移除了两个组件。',
    '模型里有两项同时改变。',
  ],
  single: [
    'Only the gate changed, as shown in Fig. 2.',
    'Table 4 reports effects of a single change.',
    'We removed only the encoder.',
    'The decoder alone was disabled.',
    '仅移除了其中的模块。',
    '图中单独改变了学习率。',
  ],
  unknown: [
    'We test both datasets.',
    'A single sample is drawn.',
    'No single change was made.',
    'The only measurement is accuracy.',
    'A shorter delay alone cannot establish a benefit.',
    'A joint distribution was estimated.',
    'The entire test set was repeated.',
    'No joint intervention was performed.',
    'Only the decoder changed. Both components changed in another row.',
    '整体精度更好。',
    '测试条件共同决定精度。',
    '不只是单一组件变化。',
    '没有单独改变学习率。',
  ],
}
for (const [kind, rows] of Object.entries(cases))
  test('experimental scope ' + kind + ' needs explicit evidence of an intervention', () => {
    assert.deepEqual(
      rows.filter((row) => scope(row) !== kind),
      [],
    )
  })

test('questions and uncertainty span abbreviations without erasing a separate result', () => {
  for (const input of [
    'There is no evidence in Fig. 3 for a joint intervention.',
    'We cannot infer that only the decoder changed in Figure 3.',
    'Does Fig. 3b show a single change?',
    'It is unclear whether a 0.03 difference represents a joint intervention.',
    'No evidence was found, e.g. in Figs. 3 and 4, for a single change.',
    '从图 3 无法确认仅改变了学习率。',
    '图 3 是否只改变了编码器？',
  ])
    assert.equal(scope(input), 'unknown', input)
  assert.equal(scope('Was this a joint intervention? We removed only the gate.'), 'single')
  assert.equal(scope('图中是否只改变了学习率？实验同时移除了两个组件。'), 'joint')
})
