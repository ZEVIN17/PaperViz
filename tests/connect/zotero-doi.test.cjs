'use strict'
const assert = require('node:assert/strict')
const test = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const { fixture } = require('./zotero-fixture.cjs')
test('accepting a differently formatted DOI keeps the original Markdown link and text intact', async (t) => {
  const { state, id, call, apply, check, store } = await fixture(t)
  store.save(id, 'note', 'main', { html: 'See full text.' })
  await call('vault')
  await call('mirrorEnable', { allow: true, vault: state.vault, zh: false })
  await call('mirrorSync')
  const name = (await call('mirrorPaper', { paper: id })).note
  const output = path.join(state.vault, name)
  const before = fs.readFileSync(output, 'utf8')
  assert(before.includes('[DOI](https://doi.org/10.1234/PaperViz)'))
  state.parent.data.DOI = 'https://doi.org/10.1234/PaperViz'
  const plan = await check()
  assert.equal(plan.block, null)
  await apply(plan)
  await call('mirrorSync')
  const after = fs.readFileSync(output, 'utf8')
  assert.equal((after.match(/\[DOI\]/g) || []).length, 1)
  assert.equal(after, before)
  assert.equal(store.item(id).metadata.zotero.doi, state.parent.data.DOI)
})
test('a pasted encoded DOI path resolves locally without accepting a lookalike domain or extra URL parameters', async (t) => {
  const { id, call, state } = await fixture(t)
  assert.equal((await call('zoteroLinks', { q: 'https://dx.doi.org/10.1234/%50aperViz' })).items[0].id, id)
  for (const q of [
    'https://doi.org.example/10.1234/PaperViz',
    'https://doi.org/10.1234/PaperViz?other=true',
    'https://doi.org/10.1234/PaperViz#section',
  ]) {
    assert.equal((await call('zoteroLinks', { q })).count, 0)
  }
  assert.equal(state.calls.length, 0)
})
