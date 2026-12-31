const test = require('node:test')
const assert = require('node:assert/strict')
const lens = () => import('../src/lens.js')
test('lens routes short words, acronyms, math and passages without converting numbers', async () => {
  const { classify } = await lens()
  for (const [s, k] of [
    ['comprehension', 'word'],
    ['AUC', 'abbr'],
    ['return anchor', 'phrase'],
    ['F = ma', 'formula'],
    ['∫ α β', 'formula'],
    ['Why does this follow?', 'sentence'],
    ['Only one. Another one.', 'passage'],
    ['x'.repeat(4001), 'long'],
    [' \n ', 'empty'],
  ])
    assert.equal(classify(s), k, s)
})
test('full translation is a direct answer only for the exact passage', async () => {
  const { sourceFor } = await lens()
  const text = 'The mean is 12 seconds.'
  const blocks = [
    { text, page: 1, y: 0.2 },
    { text: 'Compute the mean.', page: 1, y: 0.74 },
    { text, page: 2, y: 0.3 },
  ]
  const tr = (b) => (b.y === 0.2 ? '均值为 12 秒。' : '计算均值。')
  assert.equal(sourceFor(text, null, 1, blocks, tr).exact, '均值为 12 秒。')
  const partial = sourceFor('mean', { rects: [{ y: 0.72 }] }, 1, blocks, tr)
  assert.equal(partial.exact, undefined)
  assert.equal(partial.parallel, '计算均值。')
  assert.equal(partial.y, 0.72)
  assert.equal(sourceFor('nonexistent', null, 2, blocks, tr).found, false)
})
test('lookup history protects bookmarks, damaged records and unsafe Markdown', async () => {
  const { retain, readLog, markdown } = await lens()
  const rows = Array.from({ length: 112 }, (_, i) => ({
    id: String(i),
    text: '[test](https://example.invalid) <script>',
    page: 2,
    star: i === 110,
  }))
  assert.equal(retain(rows).length, 81)
  assert.equal(retain(rows).at(-1).id, '110')
  assert.equal(readLog({ entries: [...rows, rows[2]] }), null)
  assert.equal(readLog({ entries: [{ id: 5 }] }), null)
  assert.equal(readLog({ entries: rows }), rows)
  const md = markdown([{ ...rows[0], paper: 'abc', answer: '<i>test</i>' }], '# Book')
  assert(!md.includes('<script>') && !md.includes('](https://'))
  assert(md.includes('paperviz://open/abc?page=2'))
})
test('only starred lens entries from current, nontrashed papers appear in a library', async () => {
  const { DatabaseSync } = require('node:sqlite'),
    db = new DatabaseSync(':memory:')
  const { stars } = require('../desktop/lens.cjs')
  try {
    db.exec(
      "CREATE TABLE papers(id,title,deleted); CREATE TABLE records(paper,kind,id,value);INSERT INTO papers VALUES('x','A',0),('y','B',1)",
    )
    for (const paper of ['x', 'y'])
      for (const kind of ['history', 'chat'])
        db.prepare('INSERT INTO records VALUES(?,?,?,?)').run(
          paper,
          kind,
          'lens-v1',
          JSON.stringify({
            entries: [
              { text: 'mean', answer: '均值', star: true, page: 1 },
              { text: 'private', answer: '私有', star: false, page: 2 },
            ],
          }),
        )
    assert.deepEqual(
      stars(db).map((x) => [x.paper, x.text]),
      [['x', 'mean']],
    )
  } finally {
    db.close()
  }
})
test('single lookup sends bounded context with no conversation, tools or adjacent document', () => {
  const { format } = require('../desktop/connect/ai.cjs')
  const d = {
    lens: 'explain',
    text: 'mean',
    context: 'a'.repeat(480) + ' PRIVATE',
    lang: 'zh',
    history: [{ role: 'user', content: 'secret' }],
  }
  const f = format(d, true)
  assert(f.ephemeral && !f.text.includes('PRIVATE') && !f.text.includes('secret') && !f.threadId)
  assert.equal(JSON.parse(f.text).source, 'mean')
  assert.throws(() => format({ ...d, text: 'x'.repeat(4001) }, true), /Invalid/)
})
test('short contexts stay intact, snippets show omissions, embedded letters do not create a source', async () => {
  const { sourceFor } = await lens()
  const body = 'Evidence for this hypothesis rests on a single observation. '.repeat(4) + 'No consensus.'
  const find = (q, text = body) => sourceFor(q, null, 1, [{ text, page: 1, y: 0 }], () => null)
  assert.equal(find('consensus').context, body)
  assert.equal(find('consensus', body.repeat(4)).context.endsWith('…'), true)
  assert.equal(find('his').found, false)
  assert.equal(find('x+y', 'If x+y is known.').found, true)
})
test('a single term is the complete selection even without inline markers', () => {
  const { format } = require('../desktop/connect/ai.cjs')
  const data = {
    lens: 'explain',
    text: 'qualification',
    context: 'A qualification to the claim.',
    lang: 'en',
  }
  const prompt = format(data, true)
  assert.match(prompt.instructions, /"source" is the exact highlighted selection/)
  assert.equal(JSON.parse(prompt.text).source, 'qualification')
  assert.equal(JSON.parse(prompt.text).context, data.context)
})

test('deep links retain exact searchable prefixes at astral Unicode boundaries', async () => {
  const { sliceText } = require('../desktop/slice-text.cjs')
  for (const glyph of ['𝛽', '𠀋', '🔬']) {
    for (const n of [180, 220, 400, 512, 599]) {
      const source = 'a'.repeat(n - 1) + glyph + 'xyz'
      assert.equal(sliceText(source, 0, n), 'a'.repeat(n - 1))
      assert.equal(sliceText(source, 0, n + 1), 'a'.repeat(n - 1) + glyph)
      assert.equal(sliceText(source, n, n + 3), 'xy')
    }
  }
  const { markdown } = await lens()
  const [linked] = markdown(
    [{ source: 'abc\ud800x', text: 'entry', paper: 'a'.repeat(64), page: 1 }],
    'A',
  ).match(/&text=[^)]*/g)
  assert.equal(linked, '&text=abc')
})

test('a copied or exported lookup distinguishes model translation, companion translation and definitions', async () => {
  const { answerText, markdown } = await lens()
  const item = { paper: 'a'.repeat(64), page: 1, text: 'effect', answer: '效果', explanation: '解释' }
  for (const [from, en, zh] of [
    ['ai', 'AI translation · ', 'AI 译文 · '],
    ['page', 'Paper translation · ', '本篇译文 · '],
    ['lexicon', '', ''],
  ]) {
    const entry = { ...item, from }
    assert.equal(answerText(entry), en + '效果')
    assert(markdown([entry], 'Saved', (z) => z).includes('\n' + zh + '效果\n\nAI · 解释'))
  }
  assert.equal(answerText({ ...item, answer: '', from: 'ai' }), '')
})
