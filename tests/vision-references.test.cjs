const { test } = require('node:test')
const assert = require('node:assert/strict')
const lib = import('../src/vision-index.js')

test('An exact figure number finds that caption in either UI language', async () => {
  const { searchSources } = await lib
  const sources = [
    { kind: 'fig', tag: 'fig1', page: 1, text: 'Figure 1. End-to-end architecture.' },
    { kind: 'fig', tag: 'fig10', page: 1, text: '图10. Accuracy' },
    { kind: 'fig', tag: 'fig1a', page: 3, text: '图1a. Architecture' },
    { kind: 'table', tag: 'table1', page: 3, text: 'Table 1. Results for Fig. 1.' },
    { kind: 'eq', tag: 'eq1', page: 4, text: 'f = ax + b (1)' },
  ]
  for (const q of ['图 1', 'Figure 1', 'FIG. 1', 'fig1'])
    assert.deepEqual(searchSources(sources, 'all', q), [sources[0]])
  assert.deepEqual(searchSources(sources, 'all', '表1'), [sources[3]])
  assert.deepEqual(searchSources(sources, 'all', '公式（1）'), [sources[4]])
  assert.deepEqual(searchSources(sources, 'all', 'figure 1a'), [sources[2]])
  assert.deepEqual(searchSources(sources, 'table', '图1'), [])
  assert.deepEqual(searchSources(sources, 'fig', 'ArchITecture'), [sources[0], sources[2]])
  assert.deepEqual(searchSources(sources, 'all', 'p. 3'), [sources[2], sources[3]])
  assert.equal(searchSources(sources, 'all', '   '), sources)
})

test('The mention is highlighted without changing punctuation, subnumbers or lists', async () => {
  const { mentionExcerpt } = await lib
  for (const [s, tag, expected] of [
    ['Figure 11 is different from Fig. 1 here.', 'fig1', 'Fig. 1'],
    ['Figs. 2a and 2b; see Fig. 12.', 'fig2b', 'Figs. 2a and 2b'],
    ['参见图 1、2 和 3。', 'fig3', '图 1、2 和 3'],
    ['Read Table 1 and 24 quantities.', 'table24', ''],
    ['Equation (1) is the key step.', 'eq1', 'Equation (1)'],
    ['Compare [11] and [2, 1].', 'ref1', '[2, 1]'],
  ]) {
    const { before, marked, after } = mentionExcerpt(s, tag)
    assert.equal(marked, expected)
    assert.equal(before + marked + after, s)
  }
})

test('Matching the clicked text handles literal symbols, spaces and word boundaries', async () => {
  const { mentionExcerpt } = await lib
  for (const [s, label, match] of [
    ['Inland rural land use.', 'land', 'land'],
    ['[CLS] at the beginning.', '[CLS]', '[CLS]'],
    ['Check the return-anchor in the method.', 'Return anchor', 'return-anchor'],
    ['The end   to end model', 'end-to-end', 'end   to end'],
    ['这里出现了关键的模型组件。', '模型', '模型'],
    ['Escaped a+b, not aaab.', 'a+b', 'a+b'],
    ['The region is inland.', 'land', ''],
  ]) {
    const { before, marked, after } = mentionExcerpt(s, 'fig1', label)
    assert.equal(marked, match)
    assert.equal(before + marked + after, s)
  }
})

test('Long passages retain the requested mention on screen and in the unsent AI draft', async () => {
  const { mentionExcerpt, figureEvidence } = await lib
  const text =
    'Earlier unrelated material. '.repeat(25) +
    'Figure 2 reports this observation. ' +
    'More text. '.repeat(50)
  const excerpt = mentionExcerpt(text, 'fig2')
  assert.equal(excerpt.marked, 'Figure 2')
  assert(excerpt.before.startsWith('…') && excerpt.after.endsWith('…'))
  const reconstructed = excerpt.before.slice(1) + excerpt.marked + excerpt.after.slice(0, -1)
  assert(reconstructed.length <= 285)
  assert(text.includes(reconstructed))
  const source = { paper: 'this', page: 1, tag: 'fig2', sourceText: 'Fig. 2. Observations.' }
  const result = figureEvidence(source, [{ page: 2, text }], 'this', 3)
  assert.match(result.text, /Figure 2 reports this observation/)
  assert.deepEqual(result.sourcePages, [1, 2])
})
