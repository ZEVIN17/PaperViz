'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { translationMap, repairText } = require('../desktop/connect/translation-map.cjs')
const { translateBlocks } = require('../src/translator.js')

const text = '⟦PV1⟧ "Group A" used 7.20 ms.\n⟦PV2⟧ See Fig. 1b.'
const data = { text, lang: 'zh', passages: 2 }
const route = { provider: 'codex', model: 'gpt-6-luna' }
const answer = { A: '"A 组"用时 7.20 ms。', B: '见图 1b。' }

test('only genuine multi-passage batches on measured Codex routes change transport', () => {
  const mapped = translationMap(data, route)
  assert.equal(mapped.exactMeasurements, false)
  assert.equal(translationMap({ ...data, text: '⟦PV1⟧ Time\n⟦PV2⟧ 3 pm' }, route).exactMeasurements, false)
  assert.equal(translationMap({ ...data, text: '⟦PV1⟧ Lead\n⟦PV2⟧ 5 mV' }, route).exactMeasurements, true)
  assert.equal(
    translationMap({ ...data, text: '⟦PV1⟧ Time\n⟦PV2⟧ 5 seconds' }, route).exactMeasurements,
    false,
  )
  assert.deepEqual(mapped.source, { A: '"Group A" used 7.20 ms.', B: 'See Fig. 1b.' })
  assert.equal(mapped.restore(JSON.stringify(answer)), '⟦PV1⟧ ' + answer.A + '\n⟦PV2⟧ ' + answer.B)
  for (const patch of [
    { passages: undefined },
    { passages: 1 },
    { passages: 3 },
    { lang: 'en' },
    { lens: 'translate' },
    { image: 'photo' },
    { text: text + '\nextra' },
    { text: text + '\u2028extra' },
    { text: text + '\u2029extra' },
    { text: text.replace('PV2', 'PV1') },
    { text: text + '⟦PV3⟧' },
    { text: text + ' \\beta' },
    { text: text.replace('See Fig. 1b.', ' ') },
  ])
    assert.equal(translationMap({ ...data, ...patch }, route), undefined)
  for (const provider of ['local', 'api', 'claude', 'dsh', 'opencode'])
    assert.equal(translationMap(data, { ...route, provider }), undefined)
  assert.equal(translationMap(data, { ...route, model: 'other' }), undefined)
  for (const model of ['gpt-6-terra', 'gpt-6.1-terra-preview', 'prefix-gpt-6.1-terra'])
    assert.equal(translationMap(data, { ...route, model }), undefined)
  const terra = { provider: 'codex', model: 'gpt-6.1-terra' }
  const measurements = translationMap(data, terra)
  assert.deepEqual(measurements.source, mapped.source)
  assert.equal(measurements.restore(JSON.stringify(answer)), mapped.restore(JSON.stringify(answer)))
  assert.equal(measurements.restore('{"A":"A","A":"B","B":"C"}'), '')
  assert.equal(translationMap({ ...data, lang: 'en' }, terra), undefined)
  assert.equal(translationMap({ ...data, passages: 0 }, terra), undefined)
  assert.equal(translationMap(data, { ...terra, provider: 'api' }), undefined)
})

test('ambiguous or malformed responses fail closed before any passage is published', () => {
  const { restore } = translationMap(data, route)
  for (const raw of [
    'bad',
    'null',
    '[]',
    '{}',
    '{"A":"甲","B":false}',
    '{"A":{},"B":"乙"}',
    '{"A":"a","A":"b","B":"c"}',
    '{"B":"b","A":"a"}',
    '{"A":"a","B":"b","C":"c"}',
    '{"A":"a","B":"b","__proto__":"x"}',
    JSON.stringify({ ...answer, B: ' ' }),
    JSON.stringify({ ...answer, A: 'a\nb' }),
    JSON.stringify({ ...answer, A: 'a\u2028b' }),
    JSON.stringify({ ...answer, A: 'a\u2029b' }),
    JSON.stringify({ ...answer, B: '\ud800' }),
    JSON.stringify({ ...answer, B: '⟦PV1⟧ 甲' }),
    JSON.stringify({ ...answer, B: '\b' }),
    JSON.stringify(answer) + ' done',
  ])
    assert.equal(restore(raw), '', raw)
})

test('repair requests revert to ordinary tags after a bad structured response', async () => {
  const items = Array.from({ length: 4 }, (_, i) => ({ page: 2, key: 'k' + i, text: 'Result ' + i }))
  const counts = [],
    out = {}
  await translateBlocks(items, {
    active: () => true,
    concurrency: 2,
    query: async (text, passages) => {
      counts.push(passages)
      const mapped = translationMap({ ...data, text, passages }, route)
      return mapped ? mapped.restore('{"A":"wrong"}') : text.replaceAll('Result', '结果')
    },
    write: async (rows) => Object.assign(out, rows),
  })
  assert.deepEqual(counts, [4, 0, 0])
  assert.deepEqual(out, { k0: '结果 0', k1: '结果 1', k2: '结果 2', k3: '结果 3' })
})

test('a leftover JSON map behind a repair tag is retried without repeating valid siblings', async () => {
  for (const model of ['gpt-6-luna', 'gpt-6.1-terra']) {
    const items = Array.from({ length: 4 }, (_, i) => ({ page: 2, key: 'k' + i, text: 'Result ' + i }))
    const calls = []
    const out = {}
    await translateBlocks(items, {
      active: () => true,
      concurrency: 2,
      query: async (text, passages) => {
        calls.push(text)
        const req = { ...data, text, passages }
        const provider = { ...route, model }
        const mapped = translationMap(req, provider)
        if (mapped) return mapped.restore('{"A":"incomplete"}')
        const translated = text.replaceAll('Result', '结果')
        return repairText(req, provider, translated.replace('⟦PV2⟧ 结果 1', '⟦PV2⟧ {"B":"结果 1"}'))
      },
      write: async (rows) => {
        assert(!JSON.stringify(Object.values(rows)).includes('{'))
        Object.assign(out, rows)
      },
    })
    assert.equal(calls.length, 4)
    assert.deepEqual(
      calls.filter((s) => !s.includes('⟦')),
      ['Result 1'],
    )
    assert.deepEqual(out, { k0: '结果 0', k1: '结果 1', k2: '结果 2', k3: '结果 3' })
  }
})

test('repair keeps literal JSON and adjacent code, and never removes a delimiter', () => {
  const req = { ...data, passages: 0, text: '⟦PV1⟧ {"A":"Key"}\n⟦PV2⟧ Results' }
  const reply = '⟦PV1⟧ {"A":"键"}\n⟦PV2⟧ \n { "N" : "结果" }'
  assert.equal(repairText(req, route, reply).trim(), '⟦PV1⟧ {"A":"键"}\n⟦PV2⟧')
  assert.equal(repairText(req, { ...route, provider: 'api' }, reply), reply)
  assert.equal(repairText({ ...req, passages: 2 }, route, reply), reply)
  for (const value of ['⟦PV1⟧ {"A":"键"}\n⟦PV2⟧ {"total":5}', '⟦PV2⟧ {"B":"乙"}\n⟦PV1⟧ 甲']) {
    assert.equal(repairText(req, route, value), value)
  }
})
