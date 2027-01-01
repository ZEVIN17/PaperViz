'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const { createHash } = require('node:crypto')
const { Store } = require('../../desktop/store.cjs')
const { createSync } = require('../../desktop/connect/zotero-sync.cjs')
const { fixture } = require('./sync-zotero-fixture.cjs')
const pdf = Buffer.from('%PDF-1.7\nfixture\n%%EOF')
const hash = (b) => createHash('sha256').update(b).digest('hex')
function isolate(t, web = false) {
  // Match the native folder picker and fs.promises.realpath, including Windows 8.3 temp aliases.
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'pv-zsync-')))
  const store = new Store(path.join(root, 'Library'))
  const z = fixture(root, web)
  const electron = {
    dialog: { showOpenDialog: async () => ({ filePaths: [z.dir] }) },
    safeStorage: {
      isEncryptionAvailable: () => true,
      encryptString: () => Buffer.from('cipher'),
      decryptString: () => z.secret,
    },
  }
  const open = () =>
    createSync({
      root,
      store,
      electron,
      notify: () => {},
      request: z.request,
      config: () => ({ collection: z.collection }),
      collections: { verify: () => {} },
    })
  let app = open()
  const call = (action, data = {}) => app.invoke({ action, ...data })
  const restart = () => {
    app.close()
    app = open()
  }
  const preview = () => call('preview', { webKey: web ? z.secret : '', folders: true, allow: true })
  const start = async () => {
    const p = await preview()
    assert.equal(p.phase, 'ready', JSON.stringify(p))
    return call('enable', { ticket: p.ticket, allow: true })
  }
  const local = (bytes = pdf, meta = {}) =>
    store.importPDF(bytes, 'paper.pdf', { title: 'My paper', author: 'Jane', ...meta })
  const parent = (data = {}) =>
    z.put({
      itemType: 'journalArticle',
      collections: [z.collection.key],
      title: 'My paper',
      creators: [{ name: 'Jane', creatorType: 'author' }],
      ...data,
    })
  const attach = (p, b = pdf) =>
    z.put(
      {
        itemType: 'attachment',
        parentItem: p.key,
        linkMode: 'imported_file',
        contentType: 'application/pdf',
        filename: 'article.pdf',
        title: 'PDF',
      },
      b,
    )
  t.after(() => {
    app.close()
    store.close()
    fs.rmSync(root, { recursive: true, force: true })
  })
  return {
    z,
    store,
    call,
    restart,
    preview,
    start,
    local,
    parent,
    attach,
    root,
    changed: (...args) => app.changed(...args),
  }
}
test('preview never writes, tickets are single-use, protected credentials stay out of status', async (t) => {
  const { z, store, call, preview, local, root } = isolate(t)
  const paper = local()
  const plan = await preview()
  assert.equal(plan.stats.new, 1)
  assert.equal(z.items.size, 0)
  assert(!store.item(paper.id).metadata.zotero)
  await assert.rejects(call('enable', { allow: true, ticket: 'other' }))
  const status = await call('enable', { allow: true, ticket: plan.ticket })
  assert.equal(status.phase, 'idle', JSON.stringify(status))
  assert(!JSON.stringify(status).includes(z.secret))
  assert(!fs.readFileSync(path.join(root, 'zotero-sync.json'), 'utf8').includes(z.secret))
  await assert.rejects(call('enable', { allow: true, ticket: plan.ticket }))
  await call('stop')
  assert(!fs.existsSync(path.join(root, 'zotero-sync.json')))
  assert.equal(z.items.size, 2)
})
for (const fault of ['document', 'attachment', 'transfer', 'register']) {
  test('restart after ' + fault + ' lost response never repeats item or file', async (t) => {
    const { local, start, z, restart, call, store } = isolate(t)
    const book = local()
    z.interrupt = fault
    assert.equal((await start()).phase, 'error')
    restart()
    const s = await call('sync')
    assert.equal(s.phase, 'idle', JSON.stringify(s))
    assert.equal(s.stats.count, 0, JSON.stringify(s))
    assert.equal(z.items.size, 2)
    const paper = store.item(book.id)
    const key = paper.metadata.zotero.key
    assert.deepEqual(fs.readFileSync(path.join(z.dir, key, z.items.get(key).data.filename)), pdf)
    assert.deepEqual(store.read(book.id), pdf)
  })
}
test('existing Zotero file, changed title, additional membership and protected original', async (t) => {
  const { parent, attach, local, z, store, start, call } = isolate(t)
  const p = parent({ title: 'Published title', collections: ['ELSE0001'] })
  const file = attach(p)
  const paper = local(pdf, { page: 8 })
  const s = await start()
  assert.equal(s.phase, 'idle', JSON.stringify(s))
  assert.equal(s.stats.reuse, 1, JSON.stringify(s))
  assert.equal(store.item(paper.id).metadata.zotero.key, file.key)
  assert.deepEqual(z.items.get(p.key).data.collections, ['ELSE0001', z.collection.key])
  assert.equal(store.item(paper.id).metadata.page, 8)
  assert.equal(z.items.size, 2)
  z.put({ ...file.data }, Buffer.from('%PDF-1.7 replacement'))
  const conflict = await call('sync')
  assert.equal(conflict.stats.issues[0].code, 'editionChanged')
  assert.deepEqual(store.read(paper.id), pdf)
})
test('legacy citation is completed in place and manual desk metadata is preserved', async (t) => {
  const { parent, local, z, store, start } = isolate(t)
  const id = hash(pdf)
  const p = parent({
    itemType: 'document',
    tags: [{ tag: 'PaperViz-' + id }],
    url: 'paperviz://open/' + id + '?page=1',
  })
  local(pdf, {
    manual: true,
    zoteroCitation: { key: p.key, server: z.collection.server, sha256: id },
    bibliography: { doi: '10.1234/test', publicationTitle: 'Journal', date: '2024' },
  })
  const s = await start()
  assert.equal(s.stats.attach, 1, JSON.stringify(s))
  assert.equal(z.items.size, 2)
  assert.equal(store.item(id).metadata.zotero.parent, p.key)
  assert.equal(store.item(id).metadata.zotero.doi, '10.1234/test')
  assert.equal(z.items.get(p.key).data.itemType, 'journalArticle')
})
test('same DOI with changed bytes waits, then preserves both editions as children', async (t) => {
  const { z, local, parent, attach, start, call, store } = isolate(t)
  const p = parent({ DOI: '10.1111/test', title: 'Old title' })
  const old = attach(p)
  const b = Buffer.from('%PDF-1.7 Revision')
  local(b, { bibliography: { doi: '10.1111/TEST' } })
  const preview = await start()
  assert.equal(preview.stats.issues[0].code, 'candidate')
  assert.equal(z.items.size, 2)
  const approved = await call('resolve', { ticket: preview.stats.issues[0].ticket, choice: 'attach' })
  assert.equal(approved.phase, 'idle', JSON.stringify(approved))
  assert.equal(z.items.size, 3)
  assert.equal(store.item(hash(b)).metadata.zotero.parent, p.key)
  assert.deepEqual(fs.readFileSync(path.join(z.dir, old.key, 'article.pdf')), pdf)
})
test('detected DOI needs confirmation and never automatically publishes paper body', async (t) => {
  const { local, store, z, start, call } = isolate(t)
  const p = local()
  store.index(p.id, 1, { body: 'DOI: 10.1021/abc\nPrivate content', blocks: [] })
  const s = await start()
  assert.equal(s.stats.issues[0].code, 'doi')
  assert.equal(z.items.size, 0)
  await call('resolve', { ticket: s.stats.issues[0].ticket, choice: 'useDOI' })
  assert.equal(z.items.size, 2)
  assert(!JSON.stringify([...z.items.values()]).includes('Private content'))
})
test('trash and purged paper are not re-imported, and removing membership is respected', async (t) => {
  const { parent, attach, store, start, call, z } = isolate(t)
  const p = parent()
  attach(p)
  const s = await start()
  assert.equal(s.stats.pull, 1, JSON.stringify(s))
  const id = hash(pdf)
  store.patch(id, { deleted: 1 })
  await call('sync')
  assert(store.item(id).deleted)
  store.purge([id])
  await call('sync')
  assert(!store.item(id))
  assert.equal(z.items.size, 2)
})
test('unauthorized paths, replaced local files and trashed IDs are never overwritten', async (t) => {
  const { parent, attach, store, start, call, z } = isolate(t)
  attach(parent())
  z.badPath = 'file:///etc/not-the-attachment.pdf'
  const s = await start()
  assert.equal(s.stats.issues[0].code, 'storage')
  assert.equal(store.list().papers.length, 0)
  z.badPath = null
  const target = store.file(hash(pdf))
  fs.writeFileSync(target, 'keep me')
  const s2 = await call('sync')
  assert.equal(s2.stats.issues[0].code, 'EEXIST')
  assert.equal(fs.readFileSync(target, 'utf8'), 'keep me')
})
test('remote modification and local edit require a fresh conflict choice', async (t) => {
  const { z, local, start, call, store } = isolate(t)
  const p = local()
  await start()
  const key = store.item(p.id).metadata.zotero.parent
  store.patch(p.id, { title: 'User title', metadata: { manual: true } })
  z.put({ key, title: 'Remote title' })
  const s = await call('sync')
  assert.equal(s.stats.issues[0].code, 'metadata')
  z.put({ key, title: 'Newer title' })
  const next = await call('resolve', { ticket: s.stats.issues[0].ticket, choice: 'pull' })
  assert.equal(store.item(p.id).title, 'User title')
  await call('resolve', { ticket: next.stats.issues[0].ticket, choice: 'pull' })
  assert.equal(store.item(p.id).title, 'Newer title')
})
test('folder rename, move and pause survive restart and leave unrelated collections intact', async (t) => {
  const { z, store, local, start, call, restart } = isolate(t)
  store.set('folders', [{ id: 'one', name: 'Topic' }])
  const p = local(pdf, { folder: 'one' })
  const initial = await start()
  assert.equal(initial.phase, 'idle', JSON.stringify(initial))
  const key = store.item(p.id).metadata.zotero.parent
  const folder = z.items.get(key).data.collections[0]
  z.put({ key: folder, name: 'Remote' }, null, 'collections')
  await call('sync')
  assert.equal(store.get('folders')[0].name, 'Remote')
  await call('pause')
  restart()
  assert.equal((await call('status')).phase, 'paused')
  store.patch(p.id, { metadata: { folder: null } })
  const s = await call('resume')
  assert.equal(s.phase, 'idle', JSON.stringify(s))
  assert.deepEqual(z.items.get(key).data.collections, [z.collection.key])
})
test('web fallback verifies the current user, uploads bytes and rejects unrelated destinations', async (t) => {
  const { z, preview, local, start, call } = isolate(t, true)
  local()
  z.wrongUser = true
  assert.equal((await preview()).error, 'permission')
  z.wrongUser = false
  z.destination = 'https://example.org/untrusted'
  assert.equal((await start()).error, 'destination')
  z.destination = null
  const state = await call('sync')
  assert.equal(state.phase, 'idle', JSON.stringify(state))
  assert.equal(z.items.size, 2)
  const file = [...z.items.values()].find((r) => r.data.itemType === 'attachment')
  assert.deepEqual(fs.readFileSync(path.join(z.dir, file.key, file.data.filename)), pdf)
})
test('denied persistent grant and a swapped local server stop all writes', async (t) => {
  const { z, start, preview, local } = isolate(t)
  local()
  z.deny = true
  assert.equal((await start()).error, 'permission')
  z.swapped = true
  assert.equal((await preview()).error, 'changed')
  assert.equal(z.items.size, 0)
})

test('a local Zotero file without a cloud checksum is matched by bytes across different titles', async (t) => {
  const { z, start, parent, attach, local, store } = isolate(t)
  const other = attach(parent({ title: 'Publisher title' }))
  delete other.data.md5
  const p = local()
  const s = await start()
  assert.equal(s.stats.count, 0, JSON.stringify(s))
  assert.equal(store.item(p.id).metadata.zotero.key, other.key)
  assert.equal(z.items.size, 2)
})
test('idle synchronization performs no writes and a new desk import wakes it without a manual sync', async (t) => {
  const { z, start, local, store, changed, call } = isolate(t)
  await start()
  const p = local()
  changed('import', {})
  for (let i = 0; i < 80 && !store.item(p.id).metadata.zotero; i++)
    await new Promise((resolve) => setTimeout(resolve, 50))
  assert.equal(z.items.size, 2)
  assert(store.item(p.id).metadata.zotero)
  z.offline = true
  assert.equal((await call('sync')).error, 'offline')
  z.offline = false
  const writes = z.calls.filter(([m]) => m === 'POST').length
  assert.equal((await call('sync')).phase, 'idle')
  assert.equal(z.calls.filter(([m]) => m === 'POST').length, writes)
})
test('corrupt original, trash, built-in sample and guide do not leave the desk', async (t) => {
  const { z, start, local, store } = isolate(t)
  const p = local()
  fs.writeFileSync(store.file(p.id), '%PDF-1.7\nchanged')
  for (const k of ['guide', 'sample', 'trash']) {
    const id = local(Buffer.from('%PDF-' + k), { [k]: true }).id
    if (k === 'trash') store.patch(id, { deleted: 1 })
  }
  const result = await start()
  assert.equal(result.stats.issues[0].code, 'file')
  assert.equal(z.items.size, 0)
  assert.equal(fs.readFileSync(store.file(p.id), 'utf8'), '%PDF-1.7\nchanged')
})
test('10k personal items, only the changed metadata is read after first comparison', async (t) => {
  const { z, start, parent, call } = isolate(t)
  let one
  for (let n = 0; n < 10000; n++) one = parent({ title: 'Title ' + n, collections: ['OTHER001'] })
  const now = performance.now()
  const s = await start()
  const initial = performance.now() - now
  assert.equal(s.phase, 'idle', JSON.stringify(s))
  assert.equal(z.items.size, 10000)
  z.calls.length = 0
  const then = performance.now()
  await call('sync')
  const unchanged = performance.now() - then
  assert(!z.calls.some(([, route]) => route === 'items'))
  z.calls.length = 0
  z.put({ key: one.key, title: 'Revised' })
  const changed = await call('sync')
  assert.equal(changed.phase, 'idle')
  assert.equal(z.calls.filter(([, route]) => route === 'items').length, 2)
  assert(!z.calls.some(([m]) => m === 'POST'))
  t.diagnostic(
    '10k in-process API records, ms initial ' + Math.round(initial) + ' unchanged ' + Math.round(unchanged),
  )
})
