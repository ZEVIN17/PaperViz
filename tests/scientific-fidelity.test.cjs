'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const tr = import('../src/translator.js')
const science = import('../src/translation-integrity.js')
test('preserve decimal scale, sign and precision without changing the supplied spelling', async () => {
  const { checkPassage: check, numericTokens } = await tr
  for (const [a, b] of [
    ['r = −.320', 'r = −0.320'],
    ['The change was +.52%.', '变化量为 +0.52%。'],
    ['p < .0001', 'p < 0.0001'],
    ['A .25 mg sample', '样品重 0.25 mg'],
    ['The CI is [.15, .34].', '置信区间为 [0.15, 0.34]。'],
    ['.24e−10', '0.24e−10'],
  ])
    assert.deepEqual(check(a, b), { text: b }, a)
  for (const [a, b] of [
    ['.523', '523'],
    ['.050', '0.05'],
    ['+.27', '.27'],
    ['−.04', '+.04'],
    ['− .04', '.04'],
    ['.2e−10', '2e−10'],
    ['r=.54', 'r=54'],
    ['p < .001', 'p < 001'],
    ['变化为.23%', '变化为23%'],
  ])
    assert.equal(check(a, b).issue, 'number', a)
  assert.equal(numericTokens('v.23, Sec.2.2 Fig.3 and 4,000.25'), '23|2.2|3|4,000.25')
  assert.equal(numericTokens('A value of .40 (±.02).'), '0.40|0.02')
})
test('comparison normalization does not shift the printed UTF-16 offsets', async () => {
  const { scientificSpans } = await science
  const s = '🔎 .25 mg and .45e-3, then 55 mL'
  const captures = scientificSpans(s).map(([a, b]) => s.slice(a, b))
  for (const item of ['.25 mg', '.45e-3', '55 mL']) assert(captures.includes(item), item)
})
test('unit checks allow explicit aliases, reject scaling and include the denominator', async () => {
  const { checkPassage: check } = await tr
  for (const [a, b] of [
    ['4 h', '4 小时'],
    ['1 hour', '1 小時'],
    ['14 kWh', '14 千瓦时'],
    ['10 W', '10 W'],
    ['.4 V', '0.4 伏特'],
    ['5 min', '5 分钟'],
    ['3 volts', '3 V'],
    ['5 minutes', '5 分鐘'],
    ['14 Wh', '14 瓦時'],
    ['3.5 kWh/day', '3.5 kWh/day'],
    ['3 minutes left. Fig. 2A.', '还余 3 分钟。图 2(A)。'],
    ['2 A minute number of samples', '2 极少的样本'],
  ])
    assert.equal(check(a, b).text, b, a)
  for (const [a, b] of [
    ['7 h', '7 min'],
    ['14 kWh', '14 Wh'],
    ['14 MWh', '14 mWh'],
    ['5 kg/h', '5 kg'],
    ['12 Wh', '12 W'],
    ['7 minutes', '7 小时'],
    ['7 hours', '7 分钟'],
    ['3 volts', '3 mV'],
    ['5 ms', '5 min'],
    ['3.2 V', '3.2'],
  ])
    assert.equal(check(a, b).issue, 'unit', a)
})
test('explicit subfigure chains and roman tables preserve suffix, role, order and range', async () => {
  const { checkPassage: check } = await tr
  for (const [a, b, bad] of [
    ['See Table IV.', '见表 IV。', '见表 VI。'],
    ['TABLE XII lists the tools.', '表格XII 列出工具。', '图 XII 列出工具。'],
    ['See Figs. 3(a–c).', '见图 3（a–c）。', '见图 3（a–e）。'],
    ['For Fig. 2a, b and c.', '见图 2a、b 和 c。', '见图 2a、c 和 b。'],
    ['Compare Fig. 2(A)–(C).', '对比图 2A 至 C。', '对比图 2A 和 C。'],
    ['In Fig. 3b, a change in hue is visible.', '图 3b 显示出色调变化。', '图 3c 显示出色调变化。'],
    ['See Fig. 2a, not Fig. 2b.', '见图 2a，并非图 2b。', '见图 2a，并非图 2c。'],
    ['Fig. 2A and 3 A', '图 2(A) 和 3 A', '图 2(V) 和 3 A'],
  ]) {
    assert.equal(check(a, b).text, b, a)
    assert.equal(check(a, bad).issue, 'reference', a)
  }
  assert.equal(check('This table lists ablations.', '该表列出消融研究。').issue, undefined)
})
test('source echoes are saved, only explicit provider declines are withheld', async () => {
  const { checkPassage: check, translateBlocks } = await tr
  const en = 'The baseline changed when we replaced the decoder.'
  const zh = '我们替换解码器后重新建立了实验基线。'
  for (const [text, target] of [
    [en, 'zh'],
    [zh, 'en'],
  ]) {
    assert.equal(check(text, text, target).text, text)
    assert.equal(check(text, text, target === 'zh' ? 'en' : 'zh').text, text)
  }
  for (const value of [
    'I cannot translate this request.',
    "I'm sorry, I am unable to translate the provided text.",
    '抱歉，我无法翻译这段内容。',
    '我无法翻译这段文字。',
    'I’m sorry, but I can’t translate this request.',
  ])
    assert.equal(check(en, value, 'zh').issue, 'refusal')
  for (const value of [
    'BART',
    'Figure 1',
    'Weber, A. et al. The dynamics of chemical systems.',
    '[2] The system works best with few tasks.',
    'E = mc²',
    'The University of Cambridge',
    'Accuracy',
    'α + β',
  ])
    assert.equal(check(value, value, 'zh').text, value)
  const source = 'I cannot translate this sentence.'
  assert.equal(check(source, '抱歉，我无法翻译这句话。', 'zh').issue, undefined)
  const writes = [],
    issues = []
  await translateBlocks(
    [
      { page: 1, key: 'zh-1-0', text: en },
      { page: 1, key: 'zh-1-1', text: 'We studied the meaning of probability.' },
    ],
    {
      target: 'zh',
      active: () => true,
      query: async (s) => (s.startsWith('⟦PV') ? '⟦PV1⟧ ' + en + '\n⟦PV2⟧ 我们研究了概率的含义。' : en),
      write: async (obj) => writes.push(obj),
      onIssue: (rows) => issues.push(...rows),
    },
  )
  assert.deepEqual(writes, [{ 'zh-1-0': en, 'zh-1-1': '我们研究了概率的含义。' }])
  assert.deepEqual(issues, [])
})
