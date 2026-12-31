'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { fixture } = require('./zotero-fixture.cjs')
test('a journal can publish an unchanged title with assigned pages, issue and publication date while the PDF stays on its own page', async (t) => {
  const { id, store, state, check, apply, call } = await fixture(t)
  store.patch(id, { metadata: { page: 8, anchor: { text: 'my paragraph' } } })
  const before = store.item(id)
  const publication = {
    date: 'Spring 2026',
    publicationTitle: 'Journal of Reading Studies',
    volume: '48',
    issue: 'S2',
    pages: 'e3057',
  }
  Object.assign(state.parent.data, publication, {
    accessDate: '2027-03-07',
    url: 'https://example.invalid/only-in-zotero',
    abstractNote: 'Do not transfer unpublished comments',
  })
  const plan = await check()
  assert.equal(plan.status, 'ready')
  assert.deepEqual(plan.changes.sort(), Object.keys(publication).sort())
  assert.deepEqual(plan.eligible, [])
  assert.equal(plan.current.parentVersion, 0)
  const result = await apply(plan, true)
  assert.equal(result.status, 'same')
  const after = store.item(id)
  assert.equal(after.updated, before.updated)
  assert.equal(after.metadata.page, 8)
  assert.deepEqual(after.metadata.anchor, before.metadata.anchor)
  for (const [field, value] of Object.entries(publication))
    assert.equal(after.metadata.zotero[field], value)
  for (const field of ['accessDate', 'url', 'abstractNote'])
    assert(!Object.hasOwn(after.metadata.zotero, field))
  assert.equal((await call('zoteroLinks', { q: 'Journal of Reading' })).items[0].id, id)
  assert.equal((await call('zoteroLinks', { q: 'e3057' })).count, 1)
  assert.equal(state.picked, 0)
})
test('source-specific venue and date aliases are read without turning access dates into issue dates', async (t) => {
  const { state, check } = await fixture(t)
  const data = state.parent.data
  data.accessDate = '2027-04-01'
  for (const [kind, field] of [
    ['bookSection', 'bookTitle'],
    ['conferencePaper', 'proceedingsTitle'],
    ['webpage', 'websiteTitle'],
  ]) {
    data.itemType = kind
    data[field] = 'The collection for ' + kind
    const plan = await check()
    assert.equal(plan.current.publicationTitle, data[field])
    assert.equal(plan.current.date, '')
    delete data[field]
  }
  data.itemType = 'patent'
  data.issueDate = '2026-11-21'
  assert.equal((await check()).current.date, data.issueDate)
})
