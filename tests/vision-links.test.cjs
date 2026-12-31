const { test } = require('node:test')
const assert = require('node:assert/strict')
const library = import('../src/vision-index.js')
test('Numbered equations bind a trailing label on the same line, including Chinese punctuation', async () => {
  const { classify, tags, catalogue } = await library
  const equation = classify({ text: 'D = P - A (1)' })
  assert.equal(equation.tag, 'eq1')
  assert.equal(classify({ text: 'S = ∑wᵢxᵢ （2.4a）' }).tag, 'eq2.4a')
  assert.equal(classify({ text: 'See Eq. (2.4a)' }), null)
  assert.deepEqual([...tags('见公式（2.4a）和式（3）。')], ['eq2.4a', 'eq2.4', 'eq3'])
  const index = catalogue([
    { num: 1, blocks: [{ text: 'See Eq. (1).' }] },
    { num: 2, blocks: [{ text: 'D = P - A (1)' }] },
  ])
  assert.equal(index.mentions.get(index.entries[0].tag)[0].page, 1)
})
test('A numbered reference cannot appear as its own supporting paragraph', async () => {
  const { catalogue } = await library
  const index = catalogue([
    { num: 1, blocks: [{ text: 'The original method [1, 2] is related to [3].' }] },
    {
      num: 4,
      blocks: [
        { text: '[1] Example title. Table 1 appears in the text.' },
        { text: '[2] More literature here.' },
      ],
    },
  ])
  assert.deepEqual(
    index.mentions.get('ref1').map((x) => x.page),
    [1],
  )
  assert.deepEqual(
    index.mentions.get('ref2').map((x) => x.page),
    [1],
  )
  assert.deepEqual(
    index.mentions.get('ref3').map((x) => x.page),
    [1],
  )
  assert.deepEqual(
    index.mentions.get('table1').map((x) => x.page),
    [4],
  )
})
test('Coordinated figure, table and equation numbers preserve source order, avoiding unrelated quantities', async () => {
  const { tags } = await library
  assert.deepEqual(
    [...tags('Figures 1, 2 and 3. Tables IV and V. Eqs. (4) and (5).')],
    ['fig1', 'fig2', 'fig3', 'tableiv', 'tablev', 'eq4', 'eq5'],
  )
  assert.deepEqual([...tags('图 1、2 和 3，表 S2 及 S4。')], ['fig1', 'fig2', 'fig3', 'tables2', 'tables4'])
  assert.deepEqual(
    [...tags('Figure 1, 2020 results. Table 1 and 24 trials. Eq. 3 and 4 runs.')],
    ['fig1', 'table1', 'eq3'],
  )
  assert.deepEqual(
    [...tags('Figs. 2a and 2b; see Fig. 12, not 2. ISSN 1. [2.0, 4.5]')],
    ['fig2a', 'fig2', 'fig2b', 'fig12'],
  )
})
test('Explicit subfigures and nearby matching captions win over unrelated labels', async () => {
  const { targetFor } = await library
  const targets = [
    { page: 2, tag: 'fig1' },
    { page: 3, tag: 'fig1b' },
    { page: 5, tag: 'table4' },
    { page: 8, tag: 'fig1b' },
  ]
  assert.equal(targetFor(targets, 'Fig. 1b', 7), targets[3])
  assert.equal(targetFor(targets, 'Table 4 and Fig. 1', 1), targets[2])
  assert.equal(targetFor(targets, 'Fig. 1c', 8), targets[0])
  assert.equal(targetFor(targets, 'Fig. 10', 2), undefined)
})
