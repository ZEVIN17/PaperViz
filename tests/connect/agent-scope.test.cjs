'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { mkdtempSync, rmSync } = require('node:fs')
const { Store } = require('../../desktop/store.cjs')
const { createAgent } = require('../../desktop/connect/agent.cjs')

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'pv-grant-'))
  const store = new Store(root)
  t.after(() => {
    store.close()
    rmSync(root, { recursive: true, force: true })
  })
  const other = store.importPDF(Buffer.from('%PDF-B'), 'Other paper.pdf').id
  const paper = store.importPDF(Buffer.from('%PDF-A'), 'Selected paper.pdf').id
  const page = 2
  const text = 'A figure alone cannot establish causality.'
  const body = 'Private prefix. ' + text + ' Private suffix.'
  store.index(paper, page, { body, blocks: [] })
  store.index(paper, 3, { body: 'Private siblings.', blocks: [] })
  store.index(other, page, { body, blocks: [] })
  const events = [],
    opened = []
  const make = () =>
    createAgent({ db: store.db, open: (...args) => opened.push(args), send: (e) => events.push(e) })
  const ask = make()
  const excerpt = { paper, page, text }
  const share = () =>
    ask('shareSelection', { ...excerpt, before: 'hidden private', after: 'hidden after', tag: 'not sent' })
  const limited = (op, data) => ask(op, data, 'selection')
  return { store, make, ask, share, limited, excerpt, other, body, events, opened }
}
test('only an exact one-page selection is shared; context is explicit, replaceable and process-local', async (t) => {
  const { store, make, ask, share, excerpt } = fixture(t)
  const first = await share()
  assert(first.canContext)
  assert.deepEqual(await ask('selection'), { ...excerpt, before: '', after: '' })
  assert.equal(store.get('selection'), undefined)
  const grant = await ask('shareContext', { id: first.id, enabled: true })
  assert(grant.context)
  assert.equal((await ask('selection')).before.trim(), 'Private prefix.')
  assert.equal((await ask('selection')).after.trim(), 'Private suffix.')
  const after = await ask('shareSelection', { ...excerpt, text: 'cannot establish' })
  assert(!after.context)
  await assert.rejects(ask('shareContext', { id: first.id, enabled: true }))
  await assert.rejects(ask('shareSelection', { ...excerpt, text: 'forged' }))
  await assert.rejects(ask('shareSelection', { ...excerpt, rects: [{ page: 2 }, { page: 3 }] }))
  assert.equal((await ask('selection')).text, 'cannot establish')
  assert.equal((await ask('selection')).before, '')
  await assert.rejects(make()('selection'))
  assert(!JSON.stringify(store.backup().rows.settings).includes(first.id))
})
test('ambiguous source text never borrows nearby sentences from the first occurrence', async (t) => {
  const { store, ask, share, excerpt, body } = fixture(t)
  store.index(excerpt.paper, 2, { body: body + ' Another. ' + body, blocks: [] })
  const grant = await share()
  assert.equal(grant.canContext, false)
  await assert.rejects(ask('shareContext', { id: grant.id, enabled: true }))
  assert.equal((await ask('selection')).after, '')
  store.index(excerpt.paper, 2, { body: 'Changed. ' + excerpt.text, blocks: [] })
  await assert.rejects(ask('selection'))
})
test('selection-only mode scopes metadata, verification, navigation and proposed drafts to the current source', async (t) => {
  const { ask, share, limited, excerpt, other, opened } = fixture(t)
  assert.equal((await ask('search')).length, 2)
  assert.deepEqual(await limited('search'), [])
  await share()
  assert.deepEqual(
    (await limited('search')).map((r) => r.id),
    [excerpt.paper],
  )
  assert.deepEqual(await limited('search', { q: 'other' }), [])
  assert((await limited('verify', excerpt)).matched)
  assert.equal((await limited('verify', { ...excerpt, text: 'Private prefix.' })).matched, false)
  for (const edit of [{ paper: other }, { page: 3 }, { text: 'Private prefix.' }]) {
    const request = { ...excerpt, ...edit }
    await assert.rejects(limited('open', request))
    await assert.rejects(limited('draft', { ...request, body: 'outside' }))
  }
  await limited('open', excerpt)
  assert.deepEqual(opened, [[excerpt.paper, 2, excerpt.text]])
  await ask('revokeSelection')
  await assert.rejects(limited('draft', { paper: excerpt.paper, body: 'revoked' }))
  assert.deepEqual(await limited('search'), [])
})
test('verified drafts bind the quoted page, deduplicate pending writes and never back up a live grant', async (t) => {
  const { store, ask, share, excerpt, other, events } = fixture(t)
  const data = { ...excerpt, body: 'An interpretation.', requestId: 'review.42' }
  await assert.rejects(ask('draft', data))
  const active = await share()
  const result = await ask('draft', data)
  const again = await ask('draft', data)
  assert.equal(result.draft, again.draft)
  assert.equal(events.filter((e) => e.type === 'agent-draft').length, 1)
  assert.deepEqual(events[0], { type: 'agent-draft', paper: excerpt.paper })
  await assert.rejects(ask('draft', { ...data, body: 'A different proposal' }))
  await assert.rejects(ask('draft', { ...data, paper: other }))
  await assert.rejects(ask('draft', { ...data, text: 'Private prefix.' }))
  await assert.rejects(ask('draft', { ...data, text: undefined }))
  assert.equal(store.records(excerpt.paper).note, undefined)
  const { listDrafts, dismissDraft } = require('../../desktop/connect/agent-drafts.cjs')
  const get = () => listDrafts(store.db, excerpt.paper)[0]
  assert.deepEqual(get().source, { page: 2, text: excerpt.text })
  const backup = store.backup()
  assert(!JSON.stringify(backup).includes(active.id))
  assert(!JSON.stringify(backup.rows.records).includes(excerpt.text))
  assert(!JSON.stringify(backup).includes(data.requestId))
  await ask('revokeSelection')
  assert.equal(get().source.page, 2)
  store.index(excerpt.paper, 2, { body: 'A new page', blocks: [] })
  assert.equal(get().stale, true)
  assert(!get().source)
  dismissDraft(store.db, other, result.draft)
  assert(get())
  dismissDraft(store.db, excerpt.paper, result.draft)
  assert.equal(get(), undefined)
  assert.deepEqual(store.db.prepare('SELECT * FROM records').all(), [])
  const dir = mkdtempSync(join(tmpdir(), 'pv-restore-'))
  const restored = new Store(dir)
  t.after(() => {
    restored.close()
    rmSync(dir, { recursive: true, force: true })
  })
  restored.restore(JSON.parse(JSON.stringify(backup)))
  assert.deepEqual(listDrafts(restored.db, excerpt.paper)[0].source, { page: 2, text: excerpt.text })
  await assert.rejects(createAgent({ db: restored.db })('selection'))
})
test('legacy plain drafts remain unlinked after the reader moves pages', async (t) => {
  const { store, ask, share, excerpt } = fixture(t)
  await share()
  const result = await ask('draft', { paper: excerpt.paper, body: 'Independent thought.' })
  const { listDrafts } = require('../../desktop/connect/agent-drafts.cjs')
  const [plain] = listDrafts(store.db, excerpt.paper)
  assert.equal(plain.id, result.draft)
  assert(!plain.source)
  assert(!plain.stale)
})

test('invalid text and interrupted evidence writes never leave a truncated or orphaned draft', async (t) => {
  const { store, share, limited, excerpt, events } = fixture(t)
  const { listDrafts, dismissDraft } = require('../../desktop/connect/agent-drafts.cjs')
  const { db } = store
  const data = { ...excerpt, body: 'Unchanged text 🔍', requestId: 'review-guard' }
  await share()
  for (const body of ['silent\0truncation', 'bad\ud800']) {
    await assert.rejects(limited('draft', { ...data, body }))
  }
  db.exec(
    "CREATE TEMP TRIGGER interrupt BEFORE INSERT ON records BEGIN SELECT RAISE(ABORT, 'test failure'); END",
  )
  await assert.rejects(limited('draft', data), /test failure/)
  assert.equal(listDrafts(db, data.paper).length, 0)
  assert.equal(events.length, 0)
  db.exec('DROP TRIGGER interrupt')
  const { draft } = await limited('draft', data)
  db.exec(
    "CREATE TEMP TRIGGER interrupt BEFORE DELETE ON records BEGIN SELECT RAISE(ABORT, 'test failure'); END",
  )
  assert.throws(() => dismissDraft(db, data.paper, draft), /test failure/)
  const [intact] = listDrafts(db, data.paper)
  assert.equal(intact.source.text, excerpt.text)
  assert.equal(intact.body, data.body)
  assert.equal(events.length, 1)
})

test('local preview marks only clipped edges without adding characters to the external quotation', async (t) => {
  const { store, share, ask, excerpt } = fixture(t)
  const { paper, page, text } = excerpt
  const left = 'x'.repeat(150)
  const right = 'y'.repeat(149)
  store.index(paper, page, { body: left + text + right + '🔍', blocks: [] })
  const preview = await share()
  assert.deepEqual(preview.clipped, { before: false, after: true })
  await ask('shareContext', { id: preview.id, enabled: true })
  assert.deepEqual(await ask('selection'), { paper, page, text, before: left, after: right })
  store.index(paper, page, { body: 'x' + left + text + right, blocks: [] })
  assert.deepEqual((await share()).clipped, { before: true, after: false })
})
