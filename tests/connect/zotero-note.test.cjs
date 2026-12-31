'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { fixture } = require('./zotero-fixture.cjs')
const { snapshot, render } = require('../../desktop/connect/reading-note.cjs')

test('a retained personal desk heading must not hide an explicitly accepted source change from an authorized reading note', async (t) => {
  const { id, store, call, state, check, apply } = await fixture(t)
  store.save(id, 'note', 'main', { html: '实验 2 用时减少，但理解得分没有增长。' })
  store.patch(id, { title: '为什么快了，却没学会？', author: '小组自用缩写' })
  await call('vault')
  await call('mirrorEnable', { allow: true, vault: state.vault, zh: true })
  await call('mirrorSync')
  const name = (await call('mirrorPaper', { paper: id })).note
  const file = path.join(state.vault, name)
  fs.appendFileSync(file, '\n手写复核 · 看补充材料第 5 页\n')
  const before = fs.readFileSync(file, 'utf8')
  assert(!before.includes(state.parent.data.title))
  state.parent.data.title = 'Revision A · [article]\n## appendix'
  const first = await check()
  assert.deepEqual(first.eligible, [])
  await apply(first, true)
  await call('mirrorSync')
  const after = fs.readFileSync(file, 'utf8')
  assert(after.includes('Revision A'))
  assert(!after.includes('A. Reader'))
  assert(after.includes('为什么快了，却没学会？'))
  assert(after.includes('手写复核 · 看补充材料第 5 页'))
  assert(!after.includes('\n## appendix'))
  assert(after.includes('实验 2 用时减少'))
  state.parent.data.creators = [{ name: 'Q. Li' }]
  await apply(await check())
  await call('mirrorSync')
  const final = fs.readFileSync(file, 'utf8')
  assert.equal((final.match(/Revision A/g) || []).length, 1)
  assert.equal((final.match(/Q\. Li/g) || []).length, 1)
  assert(final.includes('小组自用缩写'))
  assert(final.endsWith('手写复核 · 看补充材料第 5 页\n'))
  const english = render(snapshot(store.db, id), name, false).body
  assert(english.includes('Revision A') && english.includes('Q. Li'))
  assert.equal(fs.readdirSync(path.dirname(file)).filter((s) => s.endsWith('.md')).length, 1)
  assert.equal(store.item(id).title, '为什么快了，却没学会？')
  assert.equal(store.item(id).author, '小组自用缩写')
})
test('accepting a citation without developing a note does not start a new Markdown file', async (t) => {
  const { id, call, state, check, apply } = await fixture(t)
  await call('vault')
  await call('mirrorEnable', { allow: true, vault: state.vault, zh: false })
  state.parent.data.title = 'Additional source title'
  await apply(await check())
  await call('mirrorSync')
  assert.equal((await call('mirrorPaper', { paper: id })).state, 'off')
  assert.equal(
    fs.readdirSync(path.join(state.vault, 'PaperViz', 'Notes')).filter((s) => s.endsWith('.md')).length,
    0,
  )
})
