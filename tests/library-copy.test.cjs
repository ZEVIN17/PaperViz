'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { Store } = require('../desktop/store.cjs')
const { snapshot, destination, boundSource, incomplete } = require('../desktop/library-copy.cjs')
const { manager } = require('../desktop/copy-task.cjs')
const { planLibrary } = require('../desktop/library-location.cjs')
const composer = require('../desktop/composer.cjs')

function library(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-backup-'))
  const folder = path.join(tmp, 'Backup')
  fs.mkdirSync(folder)
  const root = path.join(tmp, '研究 100% #1')
  const store = new Store(root)
  t.after(() => {
    if (store.db.isOpen) store.close()
    fs.rmSync(tmp, { recursive: true, force: true })
  })
  const id = store.importPDF(Buffer.from('%PDF-Example'), 'study.pdf').id
  const data = () => ({ ...destination(store.root, folder), expected: boundSource(store) })
  const copy = (options) => snapshot(store.root, data(), options)
  return { tmp, folder, root, store, id, copy, data }
}
test('portable snapshot keeps a single instant, paper identities, drafts and folder links without grants', (t) => {
  const { store, id, copy } = library(t)
  store.set('prefs', { lang: 'zh' })
  store.set('folders', [{ id: 'abc', name: '认知' }])
  store.set('starter', { initialized: true })
  store.set('selection', { private: true })
  store.set('unknown-key', 'never')
  store.set('zotero-recheck-' + id, true)
  store.save(id, 'note', 'n', { title: 'First' })
  store.save(id, 'note', 'n', { title: 'Second' })
  store.save(id, 'chat', 'c', { messages: [], stamp: 'start' })
  composer.change(store, {
    paper: id,
    id: 'c',
    edit: { expected: 'start' },
    value: { draft: 'unanswered', draftPage: 3, updatedAt: 71, stamp: 'end' },
  })
  store.index(id, 1, { body: 'indexed', blocks: [] })
  store.db.prepare("INSERT INTO drafts VALUES('d',?,'draft',1)").run(id)
  const removed = store.importPDF(Buffer.from('%PDF-second'), 'other.pdf').id
  store.patch(removed, { deleted: Date.now() })
  const receipt = copy({
    progress({ done }) {
      if (done === 0) store.save(id, 'note', 'n', { title: 'New after snapshot' })
    },
  })
  assert.equal(receipt.done, 2)
  assert.equal(store.records(id).note[0].title, 'New after snapshot')
  assert.equal(composer.read(store.db, id, 'c').draft, 'unanswered')
  const b = new Store(receipt.target)
  try {
    assert.equal(b.records(id).note[0].title, 'Second')
    assert.equal(b.records(id).chat[0].draft, 'unanswered')
    assert.equal(composer.read(b.db, id, 'c'), undefined)
    assert.equal(b.records(id).chat.length, 1)
    assert.deepEqual(b.pages(id), store.pages(id))
    assert.deepEqual(
      b.db.prepare('SELECT * FROM drafts').all(),
      store.db.prepare('SELECT * FROM drafts').all(),
    )
    assert.equal(b.item(removed).deleted, store.item(removed).deleted)
    assert.ok(b.item(removed).deleted)
    assert.equal(b.get('selection'), undefined)
    assert.equal(b.get('unknown-key'), undefined)
    assert.equal(b.get('zotero-recheck-' + id), true)
    for (const key of ['starter', 'folders', 'prefs']) assert.deepEqual(b.get(key), store.get(key))
    assert.deepEqual(b.read(id), store.read(id))
    fs.writeFileSync(b.file(id), 'copy edited')
    assert.equal(store.read(id).toString(), '%PDF-Example')
  } finally {
    b.close()
  }
})

test('rejects missing and altered originals without publishing or modifying a previous copy', (t) => {
  const { store, id, copy, folder } = library(t)
  const first = copy()
  const list = () => fs.readdirSync(folder)
  const initial = list()
  fs.writeFileSync(store.file(id), '%PDF-altered')
  assert.throws(() => copy(), /changed PDF/)
  assert.deepEqual(list(), initial)
  fs.unlinkSync(store.file(id))
  assert.throws(() => copy(), /ENOENT/)
  assert.deepEqual(list(), initial)
  assert.equal(fs.readFileSync(path.join(first.target, 'originals', id + '.pdf'), 'utf8'), '%PDF-Example')
})

test('an unfinished folder is unselectable and cancelled verification does not publish it', (t) => {
  const { store, folder, copy } = library(t)
  let cancel = false
  assert.throws(
    () =>
      copy({
        progress({ done }) {
          if (done) return
          const partial = path.join(folder, fs.readdirSync(folder)[0])
          assert.ok(fs.existsSync(path.join(partial, incomplete)))
          assert.throws(() => planLibrary(store, partial, { open: true }))
          cancel = true
        },
        check() {
          if (cancel) throw Error('cancelled by user')
        },
      }),
    /cancelled by user/,
  )
  assert.deepEqual(fs.readdirSync(folder), [])
})

test('folder and database identity are checked before copying, including a replaced parent', (t) => {
  const { root, folder, data, tmp } = library(t)
  assert.throws(() => destination(root, path.join(root, 'originals')), /outside/)
  const descriptor = data()
  fs.renameSync(folder, path.join(tmp, 'moved'))
  fs.mkdirSync(folder)
  assert.throws(() => snapshot(root, descriptor), /destination changed/)
  assert.deepEqual(fs.readdirSync(folder), [])
})

test('a damaged JSON record fails closed, even when SQLite itself passes quick_check', (t) => {
  const { store, id, copy, folder } = library(t)
  store.db.prepare("INSERT INTO records VALUES(?, 'note', 'x', '{', 1)").run(id)
  assert.throws(() => copy(), /verification failed/)
  assert.deepEqual(fs.readdirSync(folder), [])
})

test('an oversized JSON backup is stopped before materializing a single original', (t) => {
  const { store, id } = library(t)
  const bytes = JSON.parse(store.jsonBackup())
  assert.deepEqual(bytes, JSON.parse(JSON.stringify(store.backup())))
  // A sparse file exercises the true V8 limit without allocating the payload.
  fs.truncateSync(store.file(id), Math.ceil(require('node:buffer').constants.MAX_STRING_LENGTH * 0.75) + 10)
  store.read = () => {
    throw Error('Loaded the original')
  }
  assert.throws(() => store.jsonBackup(), /too large for JSON/)
})

test('cancellation in the real copy worker is single-flight, settles cleanly and allows retry', async (t) => {
  const { store, folder } = library(t)
  const seen = []
  const task = manager(store, (item) => seen.push(item.state))
  const pending = task.start(folder)
  const idle = task.idle()
  const duplicate = task.start(folder)
  task.cancel()
  await assert.rejects(duplicate, /already in progress/)
  await idle
  assert.equal((await pending).state, 'cancelled')
  assert.deepEqual(fs.readdirSync(folder), [])
  assert.equal(task.idle(), undefined)
  assert.equal((await task.start(folder)).done, 1)
  assert.equal(task.status().state, 'complete')
  assert.deepEqual(seen.slice(0, 3), ['running', 'stopping', 'cancelled'])
})

test('portable copies refuse a syntactically valid but unusable paper, page or collection', (t) => {
  const { store, copy, folder, id } = library(t)
  const reject = () => {
    assert.throws(() => copy(), /verification failed/)
    assert.deepEqual(fs.readdirSync(folder), [])
  }
  store.db.exec("UPDATE papers SET metadata='null'")
  reject()
  store.db.exec("UPDATE papers SET metadata='{}'")
  store.index(id, 1, { body: 'intact', blocks: null })
  reject()
  store.index(id, 1, { body: 'intact', blocks: [] })
  store.set('folders', [{ id: 'f' }])
  reject()
  store.set('folders', [{ id: 'f', name: 'Research' }])
  assert.equal(copy().done, 1)
})

test('a substituted staging directory never receives later originals and is never removed by cleanup', (t) => {
  const { folder, copy, tmp } = library(t)
  let name
  assert.throws(
    () =>
      copy({
        progress({ done }) {
          if (done) return
          const file = fs.readdirSync(folder).find((f) => f.startsWith('.pv-copy-'))
          name = path.join(folder, file)
          fs.renameSync(name, path.join(tmp, 'moved-original'))
          fs.mkdirSync(name)
          fs.writeFileSync(path.join(name, 'mine'), 'unrelated')
        },
      }),
    /destination changed/,
  )
  assert.deepEqual(fs.readdirSync(name), ['mine'])
  assert.equal(fs.readFileSync(path.join(name, 'mine'), 'utf8'), 'unrelated')
})

test('a copy is refused if the running source database has been replaced at its original path', (t) => {
  const { tmp, root, store } = library(t)
  // Windows locks open databases. Preserve the original identity for the replacement check.
  if (process.platform === 'win32') store.close()
  fs.renameSync(root, path.join(tmp, 'previous'))
  const replacement = new Store(root)
  replacement.close()
  assert.throws(() => boundSource(store), /destination changed/)
})

test('the record lower bound catches a JSON overflow even if the PDFs would fit', (t) => {
  const { store, id } = library(t)
  const limit = require('node:buffer').constants.MAX_STRING_LENGTH
  // Use a sparse original and a small simulated embedded payload, never load either.
  fs.truncateSync(store.file(id), 3 * Math.floor((limit - 8192) / 4))
  store.save(id, 'chat', 'with-image', { messages: [{ image: 'a'.repeat(12288) }] })
  store.read = () => {
    throw Error('Loaded an original')
  }
  assert.throws(() => store.jsonBackup(), /too large for JSON/)
})
