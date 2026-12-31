'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { setTimeout: sleep } = require('node:timers/promises')
const { fixture, sample, modified, hash } = require('./zotero-fixture.cjs')
const { Store } = require('../../desktop/store.cjs')
const timeout = (ms) => AbortSignal.timeout(ms)
async function waitFor(test, ms = 2800) {
  const signal = timeout(ms)
  while (!(await test())) await sleep(25, null, { signal })
}

test('a legacy version 0 is compared by actual fields without touching the PDF or overwriting a local title', async (t) => {
  const { id, store, state, check, apply, call } = await fixture(t, { server: '' })
  store.patch(id, {
    title: 'My reading list · 个人标题',
    subtitle: 'Private comment',
    metadata: { page: 9 },
  })
  store.save(id, 'note', 'main', { html: 'Two measures are different.' })
  const before = store.item(id)
  state.parent.data.title = 'Can people find sources more quickly?'
  state.parent.data.creators.push({ name: 'Q. Li' })
  state.parent.data.citationKey = 'New2026'
  const diff = await check()
  assert.equal(diff.watch, 'manual')
  assert.equal(diff.status, 'ready')
  assert.deepEqual(diff.changes, ['title', 'author', 'citationKey'])
  assert.deepEqual(diff.eligible, ['author'])
  assert.equal(diff.current.parentVersion, 0)
  assert.equal(diff.saved.parentVersion, 0)
  assert.deepEqual(store.item(id), before)
  await assert.rejects(call('zoteroWatch', { paper: id, allow: true }), /Check the linked/)
  store.patch(id, { metadata: { page: 12 } })
  const recency = store.item(id).updated
  const after = await apply(diff, true)
  const saved = store.item(id)
  assert.equal(saved.title, before.title)
  assert.equal(saved.author, 'A. Reader, Q. Li')
  assert.equal(saved.subtitle, before.subtitle)
  assert.equal(saved.metadata.page, 12)
  assert.equal(saved.updated, recency)
  assert.equal(saved.metadata.zotero.title, state.parent.data.title)
  assert.equal(saved.metadata.zotero.citationKey, 'New2026')
  assert.equal(after.status, 'same')
  assert.deepEqual(store.read(id), sample)
  assert.equal(store.records(id).note[0].html, 'Two measures are different.')
  assert.equal(state.picked, 0)
  assert.deepEqual(
    state.calls.map((x) => x.resource),
    [
      'users/0/items/ATTACH22',
      'users/0/items/ARTICLE2',
      'users/0/items/ATTACH22',
      'users/0/items/ARTICLE2',
    ],
  )
  await assert.rejects(apply(diff), /Check again/)
})
test('older imports without stable identity require the selected Zotero file and retain the original SHA-256', async (t) => {
  const { id, store, state, check, apply, verify } = await fixture(t, { server: '', older: true })
  state.parent.data.title = 'Changed locally, same object version'
  const plan = await check()
  assert.equal(plan.status, 'verify')
  await assert.rejects(apply(plan), /Check again/)
  const matched = await verify(plan)
  assert.equal(matched.proof, true)
  assert.equal(matched.status, 'ready')
  assert.equal(state.picked, 1)
  await apply(matched)
  const paper = store.item(id)
  assert.equal(paper.metadata.zotero.sha256, id)
  assert.equal(paper.metadata.zotero.title, state.parent.data.title)
  assert.notEqual(paper.title, state.parent.data.title)
})
test('a different PDF stays separate, carries no reading state and cannot revive a trashed version', async (t) => {
  const { id, store, state, check, apply, verify } = await fixture(t)
  store.set('folders', [{ id: 'linked', name: 'Related work' }])
  store.patch(id, { metadata: { folder: 'linked', page: 3, progress: 0.6 } })
  store.save(id, 'note', 'main', { html: 'Only old version' })
  const before = store.item(id)
  state.file.links.enclosure.length = modified.length
  state.parent.data.title = 'Another edition'
  fs.writeFileSync(state.copied, modified)
  const plan = await check()
  assert.equal(plan.status, 'verify')
  const examined = await verify(plan)
  assert.equal(examined.status, 'different')
  assert(!examined.file.added)
  assert(!store.item(hash(modified)))
  await assert.rejects(apply(examined, true), /Check again/)
  const accepted = await verify(examined, true)
  assert(accepted.file.added)
  assert.deepEqual(store.item(id), before)
  const newer = store.item(hash(modified))
  assert.equal(newer.metadata.folder, 'linked')
  assert.equal(newer.metadata.page, undefined)
  assert.equal(newer.metadata.progress, undefined)
  assert.equal(newer.metadata.zotero.comparedWith, id)
  assert.equal(accepted.siblings.items[0].reason, 'comparison')
  assert.equal(accepted.siblings.items[0].id, newer.id)
  assert.equal(store.records(newer.id).note, undefined)
  assert.deepEqual(store.read(newer.id), modified)
  store.patch(newer.id, { deleted: 42 })
  const again = await verify(accepted, true)
  assert.equal(again.file.trashed, true)
  assert(!again.file.added)
  assert.equal(store.item(newer.id).deleted, 42)
  assert.equal(again.siblings.count, 0)
})
test('source item, parent, DOI, instance and prior versions each guard their own boundary', async (t) => {
  const { id, store, state, check, apply } = await fixture(t)
  const original = store.item(id)
  state.server = 'instanceB'
  await assert.rejects(check(), /changed/)
  state.server = 'instanceA'
  state.file.data.parentItem = 'OTHERKEY'
  await assert.rejects(check(), /changed/)
  state.file.data.parentItem = state.parent.key
  state.parent.data.DOI = '10.1234/another'
  const swapped = await check()
  assert.equal(swapped.block, 'doi')
  await assert.rejects(apply(swapped), /Check again/)
  state.parent.data.DOI = '10.1234/PaperViz'
  state.parent.data.deleted = 1
  await assert.rejects(check(), /changed/)
  delete state.parent.data.deleted
  state.file.data.dateAdded = '2026-11-01T15:10:33Z'
  await assert.rejects(check(), /already linked/)
  assert.deepEqual(store.item(id), original)
  state.file.data.dateAdded = original.metadata.zotero.added
  store.patch(id, { metadata: { zotero: { ...original.metadata.zotero, parentVersion: 7 } } })
  const rollback = await check()
  assert.equal(rollback.block, 'older')
  assert(state.calls.every((x) => x.instance === 'instanceA' && !x.resource.includes('file/')))
  assert.equal(state.picked, 0)
})
test('a stale remote answer, a local author edit and a SQLite refusal each stop an adoption', async (t) => {
  const { id, store, state, check, apply } = await fixture(t)
  const original = store.item(id)
  state.parent.data.title = 'Second edition'
  const plan = await check()
  state.parent.data.title = 'Third edition'
  await assert.rejects(apply(plan, true), /Check again/)
  const next = await check()
  state.intercept = async (resource) => {
    if (resource.endsWith(state.parent.key)) store.patch(id, { author: 'My own author' })
  }
  await assert.rejects(apply(next, true), /Check again/)
  state.intercept = null
  const last = await check()
  store.db.exec(
    "CREATE TRIGGER stop_ref BEFORE UPDATE ON papers BEGIN SELECT RAISE(ABORT,'No spare space'); END",
  )
  await assert.rejects(apply(last, true), /No spare space/)
  assert.equal(store.item(id).title, original.title)
  assert.equal(store.item(id).author, 'My own author')
  assert.deepEqual(store.item(id).metadata.zotero, original.metadata.zotero)
})
test('a stale native picker cannot relabel an existing PDF or bypass metadata review through duplicate imports', async (t) => {
  const { id, store, state, call } = await fixture(t)
  const source = store.item(id)
  state.pick = () => {
    state.parent.data.title = 'Changed while choosing file'
    return { filePaths: [state.copied] }
  }
  const importCurrent = () =>
    call('attachment', { key: state.file.key, parent: state.parent.key, server: state.server })
  await assert.rejects(importCurrent(), /changed/)
  state.pick = null
  await assert.rejects(importCurrent(), /already linked/)
  assert.deepEqual(store.item(id), source)
})
test('background checks require one explicit local grant and never follow a backup or issue interval requests', async (t) => {
  const { root, id, store, state, call, detail, event, reopen, events } = await fixture(t)
  const open = () => event('records', { id, reader: true })
  await assert.rejects(call('zoteroWatch', { paper: id, allow: false }), /Check the linked/)
  await call('save', { referenceWatch: { server: state.server } })
  open()
  await sleep(510)
  assert.equal(state.calls.length, 0)
  const enabled = await call('zoteroWatch', { paper: id, allow: true })
  assert.equal(enabled.watch, 'on')
  await call('save', { provider: 'api' })
  reopen()
  assert.equal((await detail()).watch, 'on')
  state.parent.data.title = 'New bibliographic title'
  open()
  open()
  open()
  assert.equal(state.calls.length, 0)
  await waitFor(() => events.some((x) => x.type === 'references'))
  assert.equal(state.calls.length, 2)
  assert.equal((await detail()).status, 'ready')
  assert.notEqual(store.item(id).metadata.zotero.title, state.parent.data.title)
  open()
  await sleep(510)
  assert.equal(state.calls.length, 2)
  const moved = new Store(path.join(root, 'OtherLibrary'))
  try {
    moved.restore(store.backup())
    reopen(moved)
    assert.equal((await detail()).watch, 'off')
    open()
    await sleep(510)
    assert.equal(state.calls.length, 2)
  } finally {
    reopen()
    moved.close()
  }
})
test('disconnect cancels an outstanding GET and invalidates its ticket across restarts', async (t) => {
  const { id, state, call, detail, apply, check, reopen, store, event } = await fixture(t)
  await call('zoteroWatch', { paper: id, allow: true })
  state.parent.data.title = 'New title'
  const plan = await check()
  let active
  const waiting = Promise.withResolvers()
  state.intercept = async (resource, { signal }) => {
    if (resource.endsWith(state.parent.key)) {
      active = signal
      await waiting.promise
    }
  }
  const pending = apply(plan, true)
  await waitFor(() => !!active)
  await call('disconnect', { provider: 'zotero' })
  assert(active.aborted)
  waiting.resolve()
  await assert.rejects(pending)
  assert.notEqual(store.item(id).metadata.zotero.title, state.parent.data.title)
  reopen()
  assert.equal((await detail()).watch, 'off')
  await assert.rejects(apply(plan), /Check again/)
  const count = state.calls.length
  event('records', { id, reader: true })
  await sleep(510)
  assert.equal(state.calls.length, count)
})
test('only an accepted update reaches the authorized Markdown note, including user-owned content', async (t) => {
  const { id, store, state, call, check, apply } = await fixture(t)
  store.save(id, 'note', 'main', { html: 'A separate finding' })
  await call('vault')
  await call('mirrorEnable', { allow: true, vault: state.vault, zh: false })
  await call('mirrorSync')
  const status = () => call('mirrorPaper', { paper: id })
  const initial = await status()
  const output = path.join(state.vault, initial.note)
  fs.appendFileSync(output, '\nMy own sentence.\n')
  const prior = fs.readFileSync(output, 'utf8')
  assert.match(prior, /@Reader2026/)
  state.parent.data.citationKey = 'Approach2026'
  state.parent.data.title = 'Updated source title'
  const plan = await check()
  assert.equal(fs.readFileSync(output, 'utf8'), prior)
  await apply(plan, true)
  // The journal temporarily holds the old inode while checking for an
  // external writer. Wait for the new receipt, then inspect the final path.
  await waitFor(async () => {
    const current = await status()
    return current.state === 'synced' && current.updatedAt > initial.updatedAt
  }, 4500)
  const after = fs.readFileSync(output, 'utf8')
  assert.match(after, /@Approach2026/)
  assert.match(after, /My own sentence\./)
  assert.match(after, /Updated source title/)
  assert.match(after, /A separate finding/)
  assert(!after.includes('@Reader2026'))
  assert.equal((after.match(/@Approach2026/g) || []).length, 1)
})
