'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { fixture } = require('./zotero-fixture.cjs')
test('an older reference with no DOI and no visible field edits can retain its positive PDF proof metadata', async (t) => {
  const { id, store, state, check, verify, apply, reopen } = await fixture(t, { server: '', older: true })
  state.parent.data.DOI = ''
  state.parent.data.extra = ''
  const original = store.item(id)
  const uncertain = await check()
  assert.deepEqual(uncertain.changes, [])
  assert.equal(uncertain.status, 'verify')
  const proven = await verify(uncertain)
  assert.equal(proven.status, 'ready')
  assert.deepEqual(store.item(id), original)
  assert.equal((await apply(proven)).status, 'same')
  reopen()
  assert.equal((await check()).status, 'same')
  assert.equal(state.picked, 1)
  assert.equal(store.item(id).metadata.zotero.added, state.file.data.dateAdded)
  state.parent.data.title = 'Correction not a new edition'
  assert.equal((await check()).status, 'ready')
  assert.equal(state.picked, 1)
})
test('a changed citation is detected before requesting a path for the comparison dialog', async (t) => {
  const { state, check, verify, clear } = await fixture(t)
  const before = await check()
  clear()
  state.parent.data.extra = 'Citation Key: AnotherKey'
  await assert.rejects(verify(before), /changed/)
  assert.equal(state.picked, 0)
  assert(!state.calls.some((x) => x.resource.includes('/file/')))
})
test('a missing title and empty Citation Key line must not promote technical identifiers or another extra field', async (t) => {
  const { state, check, id, store, apply } = await fixture(t)
  const original = store.item(id)
  state.parent.data.title = ''
  state.parent.data.extra = 'Citation Key:\nISBN: 9781234567890'
  const plan = await check()
  assert.equal(plan.current.citationKey, '')
  assert.deepEqual(plan.eligible, [])
  await apply(plan, true)
  assert.equal(store.item(id).title, original.title)
})
test('paste a DOI link, citation or paper link straight from Markdown, entirely offline', async (t) => {
  const { state, call, id } = await fixture(t)
  state.offline = true
  const sources = [
    ' [@Reader2026] ',
    '@Reader2026',
    '[@{Reader2026}]',
    'doi: 10.1234/PaperViz',
    'https://doi.org/10.1234/PaperViz',
    'zotero://select/library/items/' + state.parent.key,
    'paperviz://open/' + id + '?page=3&text=Private',
  ]
  for (const q of sources) {
    const matches = await call('zoteroLinks', { q })
    assert.deepEqual(
      matches.items.map((r) => r.id),
      [id],
      q,
    )
  }
  assert.deepEqual(state.calls, [])
  assert.deepEqual(state.opened, [])
})
