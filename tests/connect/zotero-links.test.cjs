'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { fixture } = require('./zotero-fixture.cjs')
const { markdownCitation } = require('../../src/zotero-citation.js')
test('copy exact accepted citation keys in Markdown, omitting missing or misleading keys', () => {
  for (const key of ['Smith-2026', 'Q_Li:2018', '王2025', 'a/b2023', 'AbCd_01'])
    assert.equal(markdownCitation(key), '[@' + key + ']')
  for (const key of ['King--Charles', 'AB.', 'double::colon'])
    assert.equal(markdownCitation(key), '[@{' + key + '}]')
  for (const key of [
    null,
    {},
    'X'.repeat(601),
    'with spaces',
    'bad\nkey',
    'braces{}',
    '[x]',
    'a\u202ez',
    'a\ud800',
  ])
    assert.equal(markdownCitation(key), '')
})
test('an item key alone cannot bypass paper checks or open an external application', async (t) => {
  const { state, call } = await fixture(t)
  for (const data of [{}, { paper: null }, { server: state.server }])
    await assert.rejects(call('backlink', { key: state.parent.key, ...data }), /No valid link/)
  assert.deepEqual(state.calls, [])
  assert.deepEqual(state.opened, [])
})
test('a saved link opens only a confirmed parent, rejecting stale keys and unexpected instance for that paper', async (t) => {
  const { call, state, id, store } = await fixture(t)
  const data = { key: state.parent.key, server: state.server, paper: id }
  await assert.rejects(call('backlink', { ...data, key: 'FAKEKEY1' }), /Check again/)
  await assert.rejects(call('backlink', { ...data, server: 'not-this-library' }), /Check again/)
  assert.equal(state.calls.length, 0)
  state.parent.data.DOI = '10.1234/changed'
  await assert.rejects(call('backlink', data), /Confirm the source/)
  state.parent.data.DOI = store.item(id).metadata.zotero.doi
  state.file.data.parentItem = 'REPLACED'
  await assert.rejects(call('backlink', data), /changed/)
  state.file.data.parentItem = state.parent.key
  state.server = 'instanceB'
  await assert.rejects(call('backlink', data), /changed/)
  assert.equal(state.opened.length, 0)
  state.server = data.server
  await call('backlink', data)
  assert.deepEqual(state.opened, ['zotero://select/library/items/' + state.parent.key])
  assert.equal(state.picked, 0)
  assert(!state.calls.find((c) => c.resource.includes('file/')))
})
test('an unidentifiable older link needs a current proof before going to the source', async (t) => {
  const { call, state, id, check, verify } = await fixture(t, { server: '', older: true })
  const open = () => call('backlink', { paper: id, key: state.parent.key })
  await assert.rejects(open(), /Confirm the source/)
  assert.equal(state.opened.length, 0)
  await verify(await check())
  await open()
  assert.equal(state.opened.length, 1)
  state.parent.data.title = 'Title changed after proof'
  await assert.rejects(open(), /Confirm the source/)
  assert.equal(state.opened.length, 1)
})
test('closing a native picker retains the comparison and notifies a reopened settings page', async (t) => {
  const { id, events, state, verify, check, detail } = await fixture(t)
  state.file.data.filename = 'Other title.pdf'
  const plan = await check()
  assert.equal(plan.status, 'verify')
  state.pick = () => ({ canceled: true, filePaths: [] })
  events.length = 0
  await assert.rejects(verify(plan), /Cancelled/)
  assert.deepEqual(await detail(), plan)
  assert.deepEqual(events, [{ type: 'references', paper: id }])
  state.pick = null
  assert.equal((await verify(plan)).proof, true)
})
test('a changed local paper cannot be followed via an in-flight backlink', async (t) => {
  const { call, state, id, store } = await fixture(t)
  state.intercept = async (resource) => {
    if (resource.endsWith(state.parent.key)) store.patch(id, { deleted: Date.now() })
  }
  await assert.rejects(
    call('backlink', { paper: id, key: state.parent.key, server: state.server }),
    /No valid link/,
  )
  assert.equal(state.opened.length, 0)
})
