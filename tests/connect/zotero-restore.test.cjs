'use strict'
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const test = require('node:test')
const { Store } = require('../../desktop/store.cjs')
const { mismatch: warningKey } = require('../../desktop/connect/zotero-links.cjs')
const { fixture, modified, sample } = require('./zotero-fixture.cjs')
const flags = (store) =>
  store.db
    .prepare("SELECT key,value FROM settings WHERE key LIKE 'zotero-recheck-%'")
    .all()
    .map((x) => ({ ...x }))
async function migrate(t) {
  const info = await fixture(t)
  const { store, state, check, verify, call, id } = info
  fs.writeFileSync(state.copied, modified)
  const mismatch = await verify(await check())
  assert.equal(mismatch.status, 'different')
  await call('zoteroWatch', { paper: id, allow: true })
  const pack = store.backup()
  const flag = flags(store)[0]
  assert.equal(flag.value, 'true')
  assert(!JSON.stringify(pack).includes(info.root))
  return { ...info, pack, flag }
}
test('offline details reveal a prior file warning without retaining a preview or contacting a source', async (t) => {
  const { id, store, state, call, detail } = await fixture(t)
  const prior = store.item(id)
  state.offline = true
  assert(!(await detail()).mismatch)
  store.set(warningKey(id), true)
  await call('disconnect', { provider: 'zotero' })
  const saved = await detail()
  assert.equal(saved.mismatch, true)
  assert.equal(saved.current, undefined)
  assert.equal(saved.ticket, undefined)
  assert.deepEqual(state.calls, [])
  assert.equal(state.opened.length, 0)
  assert.equal(state.picked, 0)
  assert.deepEqual(store.item(id), prior)
})
test('restoring a different source PDF retains the one-bit warning without transferring permission to contact Zotero', async (t) => {
  const { root, state, pack, flag, id, reopen, call, event, clear, check } = await migrate(t)
  const destination = new Store(path.join(root, 'Migrated'))
  try {
    assert.equal(destination.restore(pack), 1)
    assert.deepEqual(flags(destination), [flag])
    reopen(destination)
    clear()
    assert.equal((await call('zoteroDetail', { paper: id })).watch, 'off')
    assert.equal(state.calls.length, 0)
    state.parent.data.title = 'After move'
    const current = await check()
    assert.equal(current.mismatch, true)
    assert.equal(current.status, 'verify')
    assert.equal(state.picked, 0)
    destination.patch(id, { deleted: 1 })
    destination.purge(id)
    event('purge', { id })
    assert.deepEqual(flags(destination), [])
  } finally {
    destination.close()
  }
})
test('backup cannot impose review flags on existing or unrelated papers, malformed links or arbitrary settings', async (t) => {
  const { root, store, pack, flag, id } = await migrate(t)
  const destination = new Store(path.join(root, 'Protected'))
  try {
    destination.importPDF(sample, 'Installed locally.pdf', store.item(id).metadata)
    const prior = destination.item(id)
    pack.rows.settings.push(
      { key: 'zotero-recheck-' + 'f'.repeat(64), value: 'true' },
      { key: 'referenceWatch', value: 'true' },
    )
    assert.equal(destination.restore(pack), 0)
    assert.deepEqual(destination.item(id), prior)
    assert.deepEqual(flags(destination), [])
    assert.equal(destination.get('referenceWatch'), undefined)
    const other = new Store(path.join(root, 'Unrelated'))
    try {
      pack.rows.papers[0].metadata = '{}'
      assert.equal(other.restore(pack), 1)
      assert.deepEqual(flags(other), [])
    } finally {
      other.close()
    }
    const hostile = new Store(path.join(root, 'Invalid'))
    try {
      pack.rows.papers[0].metadata = JSON.stringify(store.item(id).metadata)
      pack.rows.settings.find((row) => row.key === flag.key).value = '{"path":"not-allowed"}'
      assert.equal(hostile.restore(pack), 1)
      assert.deepEqual(flags(hostile), [])
    } finally {
      hostile.close()
    }
  } finally {
    destination.close()
  }
})
