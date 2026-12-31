'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { fixture, hash, modified, sample } = require('./zotero-fixture.cjs')
async function setup(t, options) {
  const f = await fixture(t, options)
  const { id, state, call } = f
  const other = state.add('SECOND22', 'Revision.pdf', modified)
  return {
    ...f,
    other,
    list: ({ ticket }) => call('zoteroAlternatives', { paper: id, ticket }),
    compare: ({ ticket }, key = other.file.key, add = false) =>
      call('zoteroVerify', { paper: id, ticket, other: key, add }),
  }
}
test('checking a linked paper remains scoped to its attachment and parent until the user asks for other PDFs', async (t) => {
  const { state, id, store, check, list, compare, other } = await setup(t, { server: '' })
  state.add('THIRD333', 'Extra.pdf', sample)
  state.add('TEXT4444', 'Readme.md', sample).file.data.contentType = 'text/markdown'
  state.add('WRONG555', 'Wrong parent.pdf', sample).file.data.parentItem = 'UNRELATED'.slice(0, 8)
  state.add('TRASH666', 'Removed.pdf', sample).file.data.deleted = 1
  const before = store.item(id)
  const initial = await check()
  assert(initial.hasParent)
  assert(!initial.alternatives)
  assert(!state.calls.some((c) => c.resource.includes('children')))
  await assert.rejects(compare(initial), /Check again/)
  const options = await list(initial)
  assert.deepEqual(
    options.alternatives.map((d) => d.key),
    [other.file.key, 'THIRD333'],
  )
  assert(!JSON.stringify(options).includes(state.copied))
  assert.equal(state.calls.filter((c) => c.resource.includes('children')).length, 1)
  assert(!state.calls.some((c) => c.resource.includes('file/')))
  assert.equal(state.picked, 0)
  await assert.rejects(compare(options, 'WRONG555', true), /Check again/)
  assert.equal(state.picked, 0)
  const same = await compare(options, 'THIRD333', true)
  assert.equal(same.alternative.same, true)
  assert(!same.alternative.added)
  const distinct = await compare(same)
  assert(!distinct.alternative.added)
  assert.equal(distinct.status, 'same')
  assert.equal(distinct.proof, false)
  assert(!store.item(hash(modified)))
  const imported = await compare(distinct, other.file.key, true)
  assert(imported.alternative.added)
  assert.equal(imported.status, 'same')
  assert.equal(imported.siblings.items[0].reason, 'comparison')
  assert.equal(store.item(hash(modified)).metadata.zotero.key, other.file.key)
  assert.deepEqual(store.item(id), before)
  assert.equal(store.list().papers.length, 2)
  assert.equal((await check()).status, 'same')
})
test('a changed selected attachment is rejected before a path request even with the same object version', async (t) => {
  const { state, other, check, list, compare } = await setup(t)
  const options = await list(await check())
  other.file.data.filename = 'Changed after listing.pdf'
  await assert.rejects(compare(options), /changed/)
  assert.equal(state.picked, 0)
  assert(!state.calls.some((c) => c.resource.includes('file/')))
})
test('the old parent cannot be reassigned during selection of a different attachment', async (t) => {
  const { state, other, store, check, list, compare } = await setup(t)
  const options = await list(await check())
  state.pick = () => {
    state.file.data.parentItem = 'MOVED888'
    return { filePaths: [other.copied] }
  }
  await assert.rejects(compare(options, other.file.key, true), /changed/)
  assert(!store.item(hash(modified)))
})
test('the PDF must still match its explicit byte preview at the point of adding it', async (t) => {
  const { other, store, check, list, compare } = await setup(t)
  const previous = await compare(await list(await check()))
  const replaced = Buffer.from(modified)
  replaced[10] = replaced[10] ^ 1
  fs.writeFileSync(other.copied, replaced)
  await assert.rejects(compare(previous, other.file.key, true), /Check again/)
  assert(!store.item(hash(replaced)))
  assert.equal(store.list().papers.length, 1)
})
test('legacy uncertainty cannot list or adopt other files from a possibly unrelated item', async (t) => {
  const { state, check, list } = await setup(t, { server: '', older: true })
  state.parent.data.DOI = ''
  const uncertain = await check()
  assert.equal(uncertain.hasParent, false)
  await assert.rejects(list(uncertain), /Check again/)
  assert(!state.calls.some((c) => c.resource.includes('children')))
})
