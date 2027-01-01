'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { Store } = require('../../desktop/store.cjs')
const { snapshot, render } = require('../../desktop/connect/reading-note.cjs')
const { catalog, list, related } = require('../../desktop/connect/zotero-links.cjs')
const { merge, section } = require('../../desktop/connect/vault.cjs')

function create(t) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(join(tmpdir(), 'pv-mirror-')))
  const store = new Store(join(dir, 'Library'))
  const { id } = store.importPDF(Buffer.from('%PDF-1.7\n% synthetic'), 'Study.pdf')
  store.save(id, 'note', 'n1', { html: '<p>First</p>' })
  t.after(() => {
    store.close()
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  })
  return { dir, store, id }
}

test('preloading is bounded and never shares a path or grant before successful approval', async (t) => {
  const { dir, store } = create(t)
  const threads = require('node:worker_threads')
  const Native = threads.Worker
  const path = require.resolve('../../desktop/connect/mirror.cjs')
  const prior = require.cache[path]
  delete require.cache[path]
  t.after(() => {
    delete require.cache[path]
    if (prior) require.cache[path] = prior
  })
  let workers = 0,
    grants = 0,
    fail = true,
    saved = false
  t.mock.method(threads, 'Worker', function (file, options) {
    assert.deepEqual(options.workerData, { mirror: true })
    const worker = new Native(file, options)
    workers++
    const send = worker.postMessage.bind(worker)
    worker.postMessage = (data) => {
      if (data.grant) {
        assert(saved)
        grants++
      }
      return send(data)
    }
    return worker
  })
  const vault = join(dir, 'Vault'),
    root = join(dir, 'state')
  fs.mkdirSync(vault)
  fs.mkdirSync(root)
  let cfg = { vault }
  const mirror = require(path).createMirror({
    store,
    root,
    config: () => cfg,
    set(patch) {
      if (fail) throw Error('persistence denied')
      saved = true
      Object.assign(cfg, patch)
    },
  })
  try {
    const grant = { allow: true, vault, zh: true }
    await assert.rejects(mirror.enable({ ...grant, allow: false }))
    assert.equal(workers, 0)
    const pending = [mirror.enable(grant), mirror.enable(grant)]
    mirror.stop()
    await Promise.all(pending.map((p) => assert.rejects(p, /Location changed/)))
    assert.equal(workers, 1)
    assert.equal(grants, 0)
    await assert.rejects(mirror.enable(grant), /persistence denied/)
    assert.equal(grants, 0)
    assert(!fs.existsSync(join(root, 'reading-notes.sqlite')))
    fail = false
    await mirror.enable(grant)
    assert.equal((await mirror.sync()).written, 1)
    assert.equal(grants, 1)
  } finally {
    mirror.stop()
  }
})

test('worker preload failures still allow the ordinary approved path', async (t) => {
  const { dir, store } = create(t)
  const threads = require('node:worker_threads')
  const Native = threads.Worker
  const path = require.resolve('../../desktop/connect/mirror.cjs')
  const prior = require.cache[path]
  delete require.cache[path]
  t.after(() => {
    delete require.cache[path]
    if (prior) require.cache[path] = prior
  })
  let attempts = 0
  t.mock.method(threads, 'Worker', function (file, options) {
    attempts++
    if (options.workerData.mirror) throw Error('unavailable')
    return new Native(file, options)
  })
  const vault = join(dir, 'Vault'),
    root = join(dir, 'state')
  fs.mkdirSync(vault)
  fs.mkdirSync(root)
  const state = { vault }
  const mirror = require(path).createMirror({
    store,
    root,
    config: () => state,
    set: (patch) => Object.assign(state, patch),
  })
  try {
    await mirror.enable({ allow: true, vault, zh: true })
    assert.equal((await mirror.sync()).written, 1)
    assert.equal(attempts, 2)
    // Re-authorizing an active session should not spin up a third worker
    // alongside the old writer and its replacement.
    await mirror.enable({ allow: true, vault, zh: true })
    assert.equal((await mirror.sync()).unchanged, 1)
    assert.equal(attempts, 3)
  } finally {
    mirror.stop()
  }
})

test('a compiled note query sees edits, topic changes and deletion on every call', (t) => {
  const { store, id } = create(t)
  store.patch(id, { metadata: { folder: 'current' } })
  store.set('folders', [{ id: 'current', name: 'Before' }])
  const read = () => snapshot(store.db, id)
  assert.equal(read().topic, 'Before')
  store.save(id, 'note', 'n1', { html: '<p>Second</p>' })
  store.set('folders', [{ id: 'current', name: 'After' }])
  const row = store.tx(read)
  assert.equal(row.notes[0].html, '<p>Second</p>')
  assert.equal(row.topic, 'After')
  store.patch(id, { deleted: 1 })
  assert.equal(read(), null)
})

test('plain paragraphs and repeated notes keep Turndown escaping, links and image assets', () => {
  const id = 'a'.repeat(64)
  for (const content of [
    '  1. Read this.  ',
    '   ',
    'Is it   valid？',
    '读者的记录。',
    'a &amp; b',
    '*em*',
    '<strong>Bold</strong>',
    '<img src="data:image/png;base64,iVBORw0KGgo=" alt="img">',
  ]) {
    const note = (tag) =>
      render(
        {
          id,
          title: 'Title',
          marks: [],
          notes: Array.from({ length: 15 }, (_, i) => ({
            id: 'n' + i,
            html: '<' + tag + '>' + content + '</' + tag + '>',
          })),
        },
        'PaperViz/Notes/Study.md',
        true,
      )
    assert.deepEqual(note('p'), note('P'))
  }
})

test('mixed line endings preserve the exact block and require unambiguous markers', () => {
  const key = 'e'.repeat(64)
  for (const body of ['', '\n', '\r\n', ' A \r\nB\n', '\r', '\r\r\n', '正文 🌙']) {
    for (const suffix of ['\r\n', '\n']) {
      const text = merge('Intro' + suffix, key, body).after
      const part = section(text, key)
      // A bare terminal CR followed by LF is indistinguishable from a
      // CRLF delimiter. The original digest must still flag this mismatch.
      assert.equal(part.valid, !(body === '\r' && suffix === '\n'))
      assert.equal(part.eol, suffix)
      assert.throws(() => section(text + text, key), /External edit/)
    }
  }
})

test('cached Zotero search cannot cross fields, persist stale edits or grant unrelated siblings', (t) => {
  const { store, id } = create(t)
  const link = { key: 'AT000001', server: 'demo', doi: 'https://doi.org/10.1234/Example', sha256: id }
  store.patch(id, { title: 'Alpha', author: 'Beta', metadata: { zotero: link } })
  const index = catalog(store)
  t.after(index.clear)
  const count = (q) => list(index.entries(), { q }, () => 'new').count
  assert.equal(count('ALPHA'), 1)
  assert.equal(count('aBeta'), 0)
  assert.equal(count('a\0Beta'), 0)
  assert.equal(count('10.1234/example'), 1)
  const selected = { id: 'b'.repeat(64), link: { key: 'AT000002', doi: '10.1234/example' } }
  assert.equal(related(index.entries(), selected).count, 1)
  store.patch(id, { title: 'Gamma', metadata: { zotero: { ...link, doi: '10.1234/Changed' } } })
  assert.equal(count('alpha'), 0)
  assert.equal(count('gamma'), 1)
  assert.equal(related(index.entries(), selected).count, 0)
  store.patch(id, { deleted: 1 })
  assert.equal(count('gamma'), 0)
})
