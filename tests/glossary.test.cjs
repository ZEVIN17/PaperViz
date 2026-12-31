const test = require('node:test')
const assert = require('node:assert/strict')
const terms = () => import('../src/glossary.js')
test('glossary drafts keep competing senses and exclude extra lines and non-terms', async () => {
  const { suggestions } = await terms()
  const rows = suggestions(
    [
      ['representation', '表示\n其他释义'],
      ['Representation', '表征'],
      ['AUC', 'x'.repeat(161)],
      ['F = ma', '牛顿第二定律'],
      ['Does the author explain this claim?', ''],
      ['embedding\u202e', ''],
      ['token', '词元'],
      ['CAT', '缩写'],
    ].map(([text, answer]) => ({
      text,
      answer,
      title: 'Study',
      explanation: 'should never be sent',
      source: 'private',
    })),
    'Token : 记号\ncat · 猫',
  )
  assert.deepEqual(
    rows.map((r) => [r.key, r.answer, r.used]),
    [
      ['representation', '表示', false],
      ['representation', '表征', false],
      ['AUC', '', false],
      ['token', '词元', true],
      ['CAT', '缩写', false],
    ],
  )
  assert(!/private|never|其他释义/.test(JSON.stringify(rows)))
})

test('append rejects conflicts, invisible and multi-line input without rewriting older free-form lines', async () => {
  const { appendTerms, glossaryKeys } = await terms()
  const original = '  metric  → 指标  \r\nsample\t样本\r\n作者注（保留）\r\n'
  const row = { text: 'embedding', answer: '  嵌入  ', title: 'Evidence', source: 'extra' }
  assert.equal(
    appendTerms(original, [row, { text: 'AUC', answer: '曲线下面积' }]),
    original + 'embedding · 嵌入\r\nAUC · 曲线下面积',
  )
  assert.equal(appendTerms('variant', [row]), 'variant\nembedding · 嵌入')
  assert.deepEqual([...glossaryKeys(original)], ['metric', 'sample', '作者注（保留）'])
  for (const sep of ['\t', ' · ', ':', '：', '→', '=', ' -> ', ' – ']) {
    assert.equal(appendTerms('Embedding' + sep + '向量', [row]), undefined)
  }
  for (const chosen of [
    [],
    [row, row],
    [{ ...row, text: 'sample' }],
    ...['', '\n页码', 'a\u2029b', 'a'.repeat(161)].map((answer) => [{ ...row, answer }]),
  ])
    assert.equal(appendTerms(original, chosen), undefined)
})

test('only short, starred lookups outside the trash enter the glossary picker, with no copied source', () => {
  const { DatabaseSync } = require('node:sqlite')
  const { stars } = require('../desktop/lens.cjs')
  const db = new DatabaseSync(':memory:')
  try {
    db.exec(`CREATE TABLE records(paper,kind,id,value);
      CREATE TABLE papers(id,title,deleted);
      INSERT INTO papers VALUES('a','A',0),('b','B',1),('c','C',0);
      INSERT INTO records VALUES('c','history','lens-v1','unfinished')`)
    const add = db.prepare("INSERT INTO records VALUES(?,?,'lens-v1',?)")
    const visible = {
      text: 'term',
      star: true,
      page: 1,
      answer: '译词\n其余',
      id: 'selection',
      source: 'private source',
      explanation: 'long explanation',
    }
    const entries = [
      visible,
      { ...visible, text: 'private', star: false },
      { ...visible, text: 'y'.repeat(66) },
      'not a lookup',
    ]
    for (const [id, kind] of [
      ['a', 'history'],
      ['a', 'note'],
      ['b', 'history'],
    ])
      add.run(id, kind, JSON.stringify({ entries }))
    assert.deepEqual(stars(db, true), [{ text: 'term', title: 'A', page: 1, answer: '译词' }])
  } finally {
    db.close()
  }
})
