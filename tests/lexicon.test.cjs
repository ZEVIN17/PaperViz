'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { createHash } = require('node:crypto')
const { gunzipSync } = require('node:zlib')
const test = require('node:test')
const { lookup } = require('../desktop/lexicon.cjs')
const root = path.resolve(__dirname, '../desktop/lexicon-data')
const manifest = require('../desktop/lexicon-data/manifest.json')
const hash = (b) => createHash('sha256').update(b).digest('hex')
test('academic senses, function words, phonetics, abbreviations and case', async () => {
  const pairs = [
    ['analysis', '分析'],
    ['statistic', '统计量'],
    ['statistics', '统计学'],
    ['statistical', '统计的'],
    ['statistically', '统计上'],
    ['statistically significant', '统计显著性'],
    ['confidence interval', '置信区间'],
    ['test statistic', '检验统计量'],
    ['p-value', '概率值'],
    ['odds ratio', '比值比'],
    ['resampling', '重抽样'],
    ['standard deviation', '标准差'],
    ['reproducible', '可复现'],
    ['AIC', '赤池信息准则'],
    ['baseline', '基线'],
    ['ablation study', '消融实验'],
    ['machine learning', '机器学习'],
    ['state-of-the-art', '先进'],
    ['in terms of', '而言'],
    ['Figs.', '图'],
    ['e.g.,', '例如'],
    ['GPU', '图形处理器'],
    ['US', '美国'],
    ['us', '我们'],
    ['AI', '人工智能'],
    ['we', '我们'],
    ['as', '作为'],
    ['by', '通过'],
    ['NLP', '自然语言处理'],
    ['self‑attention', '自注意力'],
    ['retrieval-augmented generation', '检索增强生成'],
    ['“experiment.”', '实验'],
    ['Ｆｉｇｕｒｅ', '插图'],
    ['experi-\nment', '实验'],
    ['re\u00adsearch', '研究'],
    ['reading', '阅读'],
  ]
  for (const [query, gloss] of pairs) {
    const hit = await lookup(query)
    assert(
      hit?.meanings.some((g) => g.includes(gloss)),
      query,
    )
    assert(hit.source)
  }
  assert.equal((await lookup('reading')).phonetic, '/ˈɹiːdɪŋ/')
  assert.equal((await lookup('model')).meanings[0].startsWith('n.'), true)
})
test('morphology resolves to a single tested headword, exact words retain their own entries', async () => {
  for (const [query, head] of Object.entries({
    models: 'model',
    studies: 'study',
    papers: 'paper',
    analyses: 'analysis',
    running: 'run',
    went: 'go',
    mice: 'mouse',
    children: 'child',
    taken: 'take',
    written: 'write',
    indices: 'index',
    criteria: 'criterion',
    hypotheses: 'hypothesis',
    observations: 'observation',
    faster: 'fast',
    LLMs: 'LLM',
  })) {
    const hit = await lookup(query)
    assert.equal(hit?.head, head, query)
    assert.equal(hit.form, query)
  }
  assert.equal((await lookup('Neural\nnetworks')).head, 'neural network')
  assert.equal((await lookup('ﬁgures')).head, 'figure')
  assert.equal((await lookup('researcher’s')).head, 'researcher')
  assert.equal((await lookup('data')).form, undefined)
})
test('unknown, empty, oversized, non-English and filename-shaped requests never access an external path', async () => {
  for (const q of [
    null,
    {},
    false,
    42,
    '',
    '汉语',
    'a'.repeat(400),
    '../../manifest.json',
    'file:///etc/passwd',
    '../desktop/lexicon-data',
    '<svg>',
    '__proto__',
    'mailto:fake@example.org',
    'zzzzqipwxz',
    'https://example.org',
    '∑ x²=10',
  ])
    assert.equal(await lookup(q), null)
})
test('simultaneous queries, no fetch or shared mutable results', async () => {
  const original = globalThis.fetch
  let calls = 0
  globalThis.fetch = () => {
    calls++
    throw Error('Unexpected network')
  }
  try {
    const rows = await Promise.all(Array.from({ length: 110 }, () => lookup('criterion')))
    assert(rows.every((r) => r.head === 'criterion'))
    rows[0].meanings.length = 0
    assert((await lookup('criterion')).meanings.length)
    assert.equal(calls, 0)
  } finally {
    globalThis.fetch = original
  }
})
test('every compressed segment, Chinese headword, attribution flag and form link is valid', () => {
  let previous = '',
    heads = 0,
    withIPA = 0,
    phrases = 0,
    abbreviations = 0
  const all = new Set(),
    forms = []
  const { parts, stats } = manifest
  for (const [n, [start, expected, size]] of parts.entries()) {
    const name = n.toString(16).padStart(3, '0') + '.gz'
    const bytes = fs.readFileSync(path.join(root, name))
    assert.equal(bytes.length, size)
    assert.equal(hash(bytes), expected)
    const data = JSON.parse(gunzipSync(bytes, { maxOutputLength: 2 * 1024 * 1024 }))
    const keys = Object.keys(data).sort()
    assert.equal(keys[0], start)
    assert(start > previous)
    previous = keys.at(-1)
    for (const [k, values] of Object.entries(data)) {
      if (typeof values === 'string') {
        forms.push(values)
        continue
      }
      assert(Array.isArray(values) && values.length > 0)
      all.add(k)
      for (const [head, ipa, flags, meanings] of values) {
        heads++
        if (ipa) withIPA++
        if (head.includes(' ')) phrases++
        if (meanings.some((m) => m.startsWith('abbr.'))) abbreviations++
        assert.equal(head.toLowerCase(), k)
        assert(ipa === '' || /^\/.+\/$/.test(ipa))
        assert(flags > 0 && flags < 16)
        assert(meandefs(meanings), head)
      }
    }
  }
  function meandefs(meanings) {
    return (
      meanings.length &&
      meanings.every((s) => /\p{Script=Han}/u.test(s) && !/[<>{}\u0000-\u001f]|https?:/i.test(s))
    )
  }
  assert.equal(heads, stats.headwords)
  assert.equal(withIPA, stats.withIPA)
  assert.equal(phrases, stats.phrases)
  assert.equal(abbreviations, stats.abbreviations)
  assert.equal(all.size, stats.headKeys)
  assert.equal(forms.length, stats.aliases)
  for (const alias of forms) assert(all.has(alias))
  assert.match(
    fs.readFileSync(path.join(root, 'NOTICE.txt'), 'utf8'),
    /creativecommons.org\/licenses\/by-sa\/4.0\//,
  )
})
test('damaged file is rejected and a repaired shard can subsequently load', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-dictionary-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const dict = path.join(dir, 'lexicon-data')
  fs.mkdirSync(dict)
  fs.copyFileSync(path.join(root, '../lexicon.cjs'), path.join(dir, 'lexicon.cjs'))
  fs.copyFileSync(path.join(root, 'manifest.json'), path.join(dict, 'manifest.json'))
  const name =
    manifest.parts
      .findLastIndex(([k]) => k <= 'ablation')
      .toString(16)
      .padStart(3, '0') + '.gz'
  fs.writeFileSync(path.join(dict, name), 'invalid')
  const isolated = require(path.join(dir, 'lexicon.cjs'))
  await assert.rejects(() => isolated.lookup('ablation'), /damaged/)
  fs.copyFileSync(path.join(root, name), path.join(dict, name))
  assert.equal((await isolated.lookup('ablation')).head, 'ablation')
})
