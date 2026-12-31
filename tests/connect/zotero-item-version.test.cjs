'use strict'
const assert = require('node:assert/strict')
const test = require('node:test')
const { fixture } = require('./zotero-fixture.cjs')
test('a newer attachment generation on a known server still needs proof when the optional file signals are absent', async (t) => {
  const { id, store, state, check, apply, verify } = await fixture(t)
  const link = store.item(id).metadata.zotero
  delete link.fileModified
  delete link.fileSize
  delete state.file.data.dateModified
  delete state.file.links
  link.version = 4
  store.patch(id, { metadata: { zotero: link } })
  state.file.version = 5
  const change = await check()
  assert.equal(change.status, 'verify')
  assert.equal(change.fileChanged, true)
  assert.deepEqual(change.changes, [])
  await assert.rejects(apply(change), /Check again/)
  const checked = await verify(change)
  assert.equal(checked.status, 'ready')
  assert.equal((await apply(checked)).status, 'same')
  assert.equal(store.item(id).metadata.zotero.version, 5)
  assert.equal(state.picked, 1)
})
test('a parent-only version bump with unrelated private fields does not request a new file comparison', async (t) => {
  const { state, check } = await fixture(t)
  state.parent.version = 7
  state.parent.data.abstractNote = 'Unrelated private comments'
  assert.equal((await check()).status, 'same')
  assert.equal(state.picked, 0)
})
