'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { fixture } = require('./zotero-fixture.cjs')

test('correcting a book review keeps author order and the institution, excluding editors and the person reviewed', async (t) => {
  const { id, state, store, check, apply } = await fixture(t)
  state.parent.data.creators = [
    { name: 'Editorial Office', creatorType: 'editor' },
    { firstName: 'Chen', lastName: 'Li', creatorType: 'author' },
    { name: 'Reviewed scholar', creatorType: 'reviewedAuthor' },
    { name: 'Writing Lab', creatorType: 'author' },
    { name: 'Translator', creatorType: 'translator' },
    { name: 'Technical support', creatorType: 'contributor' },
  ]
  const plan = await check()
  assert.equal(plan.current.author, 'Chen Li, Writing Lab')
  assert.equal(store.item(id).author, 'A. Reader')
  await apply(plan, true)
  assert.equal(store.item(id).author, 'Chen Li, Writing Lab')
})
test('primary creator roles follow the source item type and missing roles stay compatible with old adapters', async (t) => {
  const { state, check } = await fixture(t)
  const obj = state.parent.data
  for (const [kind, principal, other] of [
    ['bookSection', 'author', 'bookAuthor'],
    ['patent', 'inventor', 'attorneyAgent'],
    ['computerProgram', 'programmer', 'contributor'],
    ['presentation', 'presenter', 'contributor'],
    ['podcast', 'podcaster', 'guest'],
    ['artwork', 'artist', 'contributor'],
  ]) {
    obj.itemType = kind
    obj.creators = [
      { name: 'Other role', creatorType: other },
      { name: 'Principal', creatorType: principal },
      { name: 'Legacy creator' },
    ]
    assert.equal((await check()).current.author, 'Principal, Legacy creator', kind)
  }
})
test('a case name, statute name and email subject do not fall back to an item key', async (t) => {
  const { state, check } = await fixture(t)
  const obj = state.parent.data
  delete obj.title
  for (const [kind, field] of [
    ['case', 'caseName'],
    ['statute', 'nameOfAct'],
    ['email', 'subject'],
  ]) {
    obj.itemType = kind
    obj[field] = 'Public heading for ' + kind
    assert.equal((await check()).current.title, obj[field])
    delete obj[field]
  }
})
