'use strict'
const assert = require('node:assert/strict')
const test = require('node:test')
const { fixture } = require('./zotero-fixture.cjs')
async function standalone(t, parent) {
  const f = await fixture(t)
  const { id, store, state, link } = f
  const current = {
    ...link,
    parent,
    parentVersion: link.version,
    parentAdded: link.added,
    title: link.filename,
    author: '',
    citationKey: '',
    doi: '',
  }
  if (parent === undefined) delete current.parent
  store.patch(id, { metadata: { zotero: current } })
  return f
}
test('a formerly standalone attachment never fetches metadata from its newly assigned parent', async (t) => {
  const { check, state } = await standalone(t, null)
  await assert.rejects(check())
  assert.deepEqual(
    state.calls.map((r) => r.resource),
    ['users/0/items/' + state.file.key],
  )
})
test('very early links with no parent field are still bound to the known standalone key', async (t) => {
  const { check, state } = await standalone(t, undefined)
  await assert.rejects(check())
  assert.equal(state.calls.length, 1)
})
test('an older standalone PDF whose parent equals its own key still supports a one-item check', async (t) => {
  const { check, state, call, id } = await standalone(t, 'ATTACH22')
  delete state.file.data.parentItem
  const result = await check()
  assert.equal(state.calls.length, 1)
  assert.equal(result.hasParent, false)
  assert.equal(result.status, 'same')
  await assert.rejects(call('zoteroAlternatives', { paper: id, ticket: result.ticket }), /Check again/)
  assert.equal(state.calls.length, 1)
})
