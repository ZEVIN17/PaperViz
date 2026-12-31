'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const { create } = require('../../desktop/connect/index.cjs')
const { fixture, row } = require('./workspace-zotero.cjs')
const collections = (user) => `/users/${user}/collections`
const localCollection = collections(0) + '/NEWTEST2'
function isolated(t) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'pv-personal-')))
  const { state, request } = fixture()
  const store = new (require('../../desktop/store.cjs').Store)(path.join(dir, 'Library'))
  const opened = []
  const open = () =>
    create({
      dir,
      store,
      send: () => {},
      electron: { shell: { openExternal: async (value) => opened.push(value) } },
      zoteroRequest: request,
    })
  let app = open()
  function restart() {
    app.close()
    app = open()
  }
  const call = (op, data) => app.invoke('connect.' + op, data)
  const plan = () => call('collectionPlan')
  const connect = async (data = {}, preview) =>
    call('collectionConnect', {
      allow: true,
      create: true,
      ticket: (preview || (await plan())).ticket,
      ...data,
    })
  const writes = () => state.calls.filter((row) => row.method === 'POST' && row.path !== '/local/authorize')
  t.after(() => {
    app.close()
    store.close()
    const file = path.join(dir, 'connections/providers.json')
    if (fs.existsSync(file)) {
      const text = fs.readFileSync(file, 'utf8')
      assert(!text.includes(state.webKey))
      assert(!text.includes(state.localKey))
    }
    fs.rmSync(dir, { recursive: true, force: true })
    assert.deepEqual(state.errors, [])
  })
  return { state, store, call, plan, connect, restart, opened, writes }
}
test('Zotero 10 fixture requires approval and server ID, guards the local version, verifies before linking, stores no key', async (t) => {
  const { state, call, plan, connect, restart, opened, writes } = isolated(t)
  const p = await plan()
  assert(p.canCreate)
  await assert.rejects(connect({ allow: false }, p))
  await assert.rejects(connect({ ticket: 'forged' }))
  assert(state.calls.every((i) => i.method === 'GET'))
  const result = await connect({}, p)
  assert.equal(result.collection.name, 'PaperViz')
  assert.equal(result.collection.key, 'NEWTEST2')
  assert(!JSON.stringify(result).includes(state.localKey))
  assert.equal(writes().length, 1)
  assert.equal(state.calls.filter((r) => r.path === '/local/authorize').length, 1)
  assert.deepEqual(state.calls.at(-1), { path: localCollection, web: false, method: 'GET' })
  restart()
  assert.deepEqual((await call('status')).collection, result.collection)
  await call('collectionOpen')
  assert.deepEqual(opened, ['zotero://select/library/collections/NEWTEST2'])
  const rows = await call('zotero', { q: 'xyz', collection: 'NEWTEST2' })
  assert.equal(rows[0].title, 'Inside the collection')
  assert.equal(state.calls.at(-1).path, localCollection + '/items/top')
  state.local[0].data.name = 'Renamed'
  assert.equal((await call('collectionVerify')).collection.name, 'Renamed')
  assert.equal((await plan()).suggested, result.collection.key)
  await call('disconnect', { provider: 'collection' })
  assert.equal((await call('status')).collection, null)
  assert.equal(state.local.length, 1)
  await connect({ existing: 'NEWTEST2' })
  assert.equal(writes().length, 1)
})
test('all pages are checked before deciding to create; two matching roots require a deliberate selection', async (t) => {
  const { state, plan, connect, writes } = isolated(t)
  state.local = Array.from({ length: 105 }, (_, i) => row(String(i).padStart(8, 'A'), 'Folder ' + i))
  state.local.push(row('PARENT22', 'PaperViz'), row('CHILD222', 'PaperViz', 'PARENT22'))
  let preview = await plan()
  assert.equal(preview.items.length, 107)
  assert.equal(preview.suggested, 'PARENT22')
  assert.equal(preview.canCreate, false)
  state.local.push(row('OTHER222', 'paperviz'))
  preview = await plan()
  assert(preview.ambiguous)
  assert(!preview.suggested)
  await assert.rejects(connect({}, preview))
  const linked = await connect({ existing: 'CHILD222' })
  assert.equal(linked.collection.parent, 'PARENT22')
  assert.deepEqual(writes(), [])
})
test('non-personal rows, a swapped instance, revoked access and collection changes never redirect a write', async (t) => {
  const { state, plan, connect, writes } = isolated(t)
  state.local = [row('GROUP222', 'Private')]
  state.local[0].library.type = 'group'
  await assert.rejects(plan())
  state.local = []
  const stale = await plan()
  state.server = 'different'
  await assert.rejects(connect({}, stale), /changed/)
  state.blocked = true
  await assert.rejects(plan(), /Advanced/)
  state.blocked = false
  const earlier = await plan()
  state.local.push(row('PERSON22', 'PaperViz'))
  await assert.rejects(connect({ existing: 'PERSON22' }, earlier))
  const now = await plan()
  state.local[0].data.name = 'Renamed'
  await assert.rejects(connect({ existing: 'PERSON22' }, now))
  assert.deepEqual(writes(), [])
})
test('cancellation while Zotero is asking permission cannot bind a collection or spend a late key', async (t) => {
  const { state, call, plan, connect, writes } = isolated(t)
  const preview = await plan()
  state.wait = Promise.withResolvers()
  const pending = connect({}, preview)
  await state.wait.promise
  await call('collectionCancel', { ticket: preview.ticket })
  await assert.rejects(pending, /Stopped/)
  assert.deepEqual(writes(), [])
  assert.equal((await call('status')).collection, null)
})
for (const mode of [
  'denied',
  'local revoke',
  'backoff',
  'partial',
  'other edit',
  'lost response',
  'lost readback',
  'offline',
]) {
  test(
    'unverified setup stays disconnected after ' + mode + ' and retry creates no duplicate',
    async (t) => {
      const { state, call, plan, connect } = isolated(t)
      const preview = await plan()
      state.authorize = { denied: 403, 'local revoke': 401, backoff: 429 }[mode]
      state.partial = mode === 'partial'
      state.competing = mode === 'other edit'
      state.loseReply = mode === 'lost response'
      state.lostReadback = mode === 'lost readback'
      state.offline = mode === 'offline'
      await assert.rejects(connect({}, preview))
      assert.equal((await call('status')).collection, null)
      Object.assign(state, {
        authorize: null,
        competing: false,
        partial: false,
        loseReply: false,
        lostReadback: false,
        offline: false,
      })
      const next = await plan()
      await connect(next.suggested ? { existing: next.suggested } : {}, next)
      assert.equal(state.local.length, 1)
    },
  )
}
test('Zotero 9 local read path reuses a collection without contacting the Web API', async (t) => {
  const { state, plan, connect, writes } = isolated(t)
  state.server = ''
  state.local.push(row('LEGACY22', 'Manuscripts'))
  const preview = await plan()
  assert(!preview.canCreate && preview.webOption)
  await assert.rejects(connect({}, preview))
  const result = await connect({ existing: 'LEGACY22' })
  assert.equal(result.collection.name, 'Manuscripts')
  assert(state.calls.every((item) => !item.web))
  assert.deepEqual(writes(), [])
})
test('Web API fallback is bound to the same personal account, including an empty desktop library', async (t) => {
  const { state, plan, connect, call, writes } = isolated(t)
  state.server = ''
  await plan()
  assert(state.calls.every((i) => !i.web))
  const data = { webKey: state.webKey }
  state.readOnly = true
  await assert.rejects(connect(data), /personal library key/)
  state.readOnly = false
  state.keyUser = 84
  await assert.rejects(connect(data), /personal library key/)
  assert.equal(writes().length, 0)
  assert(!state.calls.some((i) => i.web && i.path !== '/keys/current'))
  state.keyUser = 42
  const result = await connect(data)
  assert.equal(result.collection.pending, true)
  assert.equal(result.collection.user, 42)
  assert.deepEqual(writes(), [{ web: true, path: collections(state.user), method: 'POST' }])
  await assert.rejects(call('collectionVerify'))
  state.local = structuredClone(state.web)
  assert.equal((await call('collectionVerify')).collection.pending, false)
  await call('disconnect', { provider: 'collection' })
  state.local = []
  await connect(data)
  assert.equal(writes().length, 1)
})

for (const web of [false, true])
  test(
    (web ? 'Web' : 'Local') +
      ' addition sends only selected bibliographic fields and recovers after losing a response',
    async (t) => {
      const { state, store, call, connect, writes } = isolated(t)
      if (web) state.server = ''
      state.local.push(row('BOOKS222', 'PaperViz'))
      state.web = structuredClone(state.local)
      const { collection } = await connect({ existing: 'BOOKS222' })
      const paper = store.importPDF(Buffer.from('%PDF-user example'), 'Private.pdf', {
        title: 'Boundary conditions',
        author: 'A. Scientist',
      })
      store.save(paper.id, 'note', 'one', { html: 'Sensitive text.' })
      const request = {
        paper: paper.id,
        title: paper.title,
        author: paper.author,
        ticket: 'local-addition',
        collection: collection.key,
        allow: true,
        ...(web && { webKey: state.webKey }),
      }
      await assert.rejects(call('collectionAdd', { ...request, allow: false }))
      await assert.rejects(call('collectionAdd', { ...request, collection: 'WRONG222' }))
      await assert.rejects(call('collectionAdd', { ...request, title: 'Changed' }))
      assert.equal(writes().length, 0)
      state.loseReply = true
      await assert.rejects(call('collectionAdd', request))
      assert.equal(writes().length, 1)
      assert.equal(store.item(paper.id).metadata.zoteroCitation, undefined)
      state.loseReply = false
      const linked = await call('collectionAdd', request)
      assert.equal(linked.created, false)
      assert.equal(writes().length, 1)
      assert.equal(state.items[0].data.url, 'paperviz://open/' + paper.id + '?page=1')
      assert.deepEqual(state.items[0].data.collections, ['BOOKS222'])
      assert.deepEqual(Object.keys(state.items[0].data).sort(), [
        'collections',
        'creators',
        'itemType',
        'relations',
        'tags',
        'title',
        'url',
      ])
      assert.doesNotMatch(JSON.stringify(state.items), /Sensitive text|%PDF|Private.pdf/)
      assert.equal(store.item(paper.id).metadata.zoteroCitation.key, 'DOCTEST2')
      await assert.rejects(call('collectionAdd', request))
      assert.equal(writes().length, 1)
      const other = store.importPDF(Buffer.from('%PDF-2'), 'Another.pdf', {
        title: paper.title,
        author: paper.author,
      })
      await assert.rejects(call('collectionAdd', { ...request, paper: other.id }), /duplicate/)
      assert.equal(writes().length, 1)
    },
  )
