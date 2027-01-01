'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { setTimeout: sleep } = require('node:timers/promises')
const { Store } = require('../../desktop/store.cjs')
const { create } = require('../../desktop/connect/index.cjs')
const { createZotero } = require('../../desktop/connect/zotero.cjs')
const { publish } = require('../../desktop/connect/mirror-files.cjs')
const { section } = require('../../desktop/connect/vault.cjs')
const sample = fs.readFileSync(path.resolve(__dirname, '../../sample/The-Reading-Gap.pdf'))
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRz0AAAAASUVORK5CYII='
async function waitFor(predicate, max = 7500) {
  const deadline = Date.now() + max
  while (Date.now() < deadline) {
    if (await predicate()) return
    await sleep(75)
  }
  assert.fail('Wait for mirror timed out')
}
function fixture(t) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'pv-notes-')))
  const vault = path.join(dir, 'Research Library')
  fs.mkdirSync(vault)
  const store = new Store(path.join(dir, 'Library'))
  const { id } = store.importPDF(sample, 'Example.pdf')
  const events = []
  let choice = vault
  const open = (db = store, user = dir) =>
    create({
      dir: user,
      store: db,
      electron: {
        dialog: { showOpenDialog: async () => ({ filePaths: [choice] }) },
      },
      send: (event) => events.push(event),
    })
  let client = open()
  async function restartAround(action) {
    client.close()
    await sleep(50)
    action()
    client = open()
    return client
  }
  const call = (op, data) => client.invoke('connect.' + op, data)
  const enable = async () => {
    await call('vault')
    return call('mirrorEnable', { allow: true, vault, zh: true })
  }
  const save = (html, other = {}) => store.save(id, 'note', 'main', { html, ...other })
  const status = () => call('mirrorPaper', { paper: id })
  const file = async () => path.join(vault, (await status()).note)
  t.after(async () => {
    client.close()
    store.close()
    await sleep(20)
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  })
  return {
    dir,
    vault,
    id,
    store,
    open,
    restartAround,
    client,
    events,
    call,
    enable,
    save,
    status,
    file,
    pick: (newPath) => {
      choice = newPath
    },
  }
}

test('only a matching, explicit grant creates dedicated writable directories and preserves existing templates', async (t) => {
  const { vault, call, save } = fixture(t)
  save('<p>Private</p>')
  await call('vault')
  assert.equal((await call('save', { mirror: true })).mirror, false)
  await assert.rejects(call('mirrorEnable', { allow: false, vault }))
  await assert.rejects(call('mirrorEnable', { allow: true, vault: vault + '-other' }))
  assert.deepEqual(fs.readdirSync(vault), [])
  const template = path.join(vault, 'PaperViz/Templates/Reading.md')
  fs.mkdirSync(path.dirname(template), { recursive: true })
  fs.writeFileSync(template, 'A preexisting template.')
  const before = fs.statSync(template).ino
  assert.equal((await call('mirrorEnable', { allow: true, vault, zh: true })).mirror, true)
  await call('mirrorSync')
  assert.equal(fs.statSync(template).ino, before)
  assert.equal(fs.readFileSync(template, 'utf8'), 'A preexisting template.')
  assert.deepEqual(fs.readdirSync(path.join(vault, 'PaperViz')).sort(), [
    'Attachments',
    'Notes',
    'Templates',
  ])
  assert.deepEqual(fs.readdirSync(path.join(vault, 'PaperViz/Attachments')), [])
  await call('mirrorDisable')
  assert.equal((await call('status')).mirror, false)
  assert.equal((await call('status')).vault, vault)
})

test('one paper gathers authored notes, active highlights, original page links, image and Zotero metadata only', async (t) => {
  const { store, id, vault, enable, save, file, call } = fixture(t)
  const other = store.importPDF(Buffer.concat([sample, Buffer.from('b')]), 'Example.pdf').id
  store.patch(id, {
    metadata: {
      folder: 'f',
      zotero: {
        key: 'AAAABBBB',
        parent: 'RRRR1111',
        doi: '10.1234/test(1)',
        citationKey: 'Lin2026',
        sha256: id,
      },
    },
  })
  store.set('folders', [{ id: 'f', name: 'Replication' }])
  const image = '<img alt="Figure" src="data:image/png;base64,' + png + '">'
  save(
    '<blockquote>Method <a href="paperviz://open/' +
      other +
      '?page=3&amp;text=x%20y">p. 3</a>' +
      image +
      '</blockquote>',
    { topic: 'Attention', title: 'A result' },
  )
  store.save(id, 'note', 'second', { html: '<p>Own thinking</p>' + image, archived: true })
  store.save(id, 'note', 'removed', { html: 'private-soft-deleted', deletedAt: Date.now() })
  store.save(id, 'marks', 'all', {
    items: [{ page: 2, id: 'quote', text: 'a (quote)', comment: 'Check Fig. 1' }],
  })
  for (const kind of ['chat', 'history', 'revision', 'tr', 'pins'])
    store.save(id, kind, 'all', { body: 'private-' + kind })
  store.save(other, 'chat', 'session', { messages: ['private-chat'] })
  await enable()
  const result = await call('mirrorSync')
  assert.equal(result.written, 1)
  const md = fs.readFileSync(await file(), 'utf8')
  for (const text of [
    'Own thinking',
    'Attention',
    'Replication',
    'A result',
    'zotero://select/library/items/RRRR1111',
    'https://doi.org/10.1234/test%281%29',
    '@Lin2026',
    'paperviz://open/' + other + '?page=3&text=x%20y',
    '?page=2&text=a%20%28quote%29',
    'Check Fig. 1',
  ])
    assert(md.includes(text), text)
  assert(!md.includes('private-') && !md.includes('data:image'))
  assert(section(md, id).valid)
  assert.equal(fs.readdirSync(path.join(vault, 'PaperViz/Notes')).length, 1)
  const assets = path.join(vault, 'PaperViz/Attachments')
  const names = fs.readdirSync(assets)
  assert.equal(names.length, 1)
  assert.equal(fs.readFileSync(path.join(assets, names[0])).toString('base64'), png)
  assert.equal(md.split('../Attachments/' + names[0]).length, 3)
  const asset = path.join(assets, names[0])
  fs.unlinkSync(asset)
  await call('mirrorSync')
  assert.equal(fs.readFileSync(asset).toString('base64'), png)
  fs.writeFileSync(asset, 'An external edit')
  assert.equal((await call('mirrorSync')).items[0].state, 'conflict')
  assert.equal(fs.readFileSync(asset, 'utf8'), 'An external edit')
})

test('renames, moves, CRLF conversion, new topics and a handwritten suffix survive in place without duplicate writes', async (t) => {
  const { id, vault, store, call, file, enable, save, status } = fixture(t)
  save('<p>Original</p>')
  await enable()
  await call('mirrorSync')
  const original = await file()
  const originalTime = fs.statSync(original, { bigint: true }).mtimeNs
  assert.equal((await call('mirrorSync')).written, 0)
  assert.equal(fs.statSync(original, { bigint: true }).mtimeNs, originalTime)
  store.patch(id, { title: 'A new title' })
  await call('mirrorSync')
  assert.equal(await file(), original)
  assert.match(fs.readFileSync(original, 'utf8'), /# A new title/)
  const moved = path.join(vault, 'PaperViz/Notes/History/Résultats.md')
  fs.mkdirSync(path.dirname(moved))
  fs.renameSync(original, moved)
  const external = '\r\n    Handwritten  \r\n\r\n第三方补充\r\n'
  fs.writeFileSync(moved, fs.readFileSync(moved, 'utf8').replaceAll('\n', '\r\n') + external)
  save('<p>After move</p>', { topic: 'Optics' })
  assert.equal((await call('mirrorSync')).written, 1)
  assert(!fs.existsSync(original))
  const md = fs.readFileSync(moved, 'utf8')
  assert(md.endsWith(external) && md.includes('Optics') && !md.match(/(?<!\r)\n/))
  assert.equal((await status()).state, 'synced')
  assert.equal((await status()).external, true)
  assert.equal((await file()).normalize(), moved.normalize())
})

test('a removed or duplicated file stays untouched and is found again by its stable identity', async (t) => {
  const { call, enable, save, file, status, vault } = fixture(t)
  save('<p>Original</p>')
  await enable()
  await call('mirrorSync')
  const source = await file(),
    copy = path.join(vault, 'PaperViz/Notes/copy.md')
  fs.copyFileSync(source, copy)
  save('<p>Updated</p>')
  await call('mirrorSync')
  assert.equal((await status()).state, 'conflict')
  assert.equal(fs.readFileSync(source, 'utf8'), fs.readFileSync(copy, 'utf8'))
  fs.unlinkSync(source)
  await call('mirrorSync')
  assert.equal(await file(), copy)
  assert.match(fs.readFileSync(copy, 'utf8'), /Updated/)
  fs.renameSync(copy, path.join(vault, 'Elsewhere.md'))
  await call('mirrorSync')
  assert.equal((await status()).state, 'missing')
  assert(!fs.existsSync(copy))
  assert(!fs.existsSync(source))
})

test('managed edits, stale approvals and deletion are held for review, both versions are recoverable', async (t) => {
  const { id, store, call, enable, save, file, status } = fixture(t)
  save('<p>First</p>')
  await enable()
  await call('mirrorSync')
  const pathName = await file()
  const original = fs.readFileSync(pathName, 'utf8').replace('First', 'Edited in Obsidian')
  fs.writeFileSync(pathName, original)
  save('<p>Changed locally</p>')
  await call('mirrorSync')
  assert.equal((await status()).state, 'conflict')
  assert.equal(fs.readFileSync(pathName, 'utf8'), original)
  const review = await call('mirrorReview', { paper: id })
  fs.appendFileSync(pathName, 'After approval')
  assert.equal((await call('mirrorResolve', review)).state, 'conflict')
  const next = await call('mirrorReview', { paper: id })
  assert.equal((await call('mirrorResolve', next)).state, 'synced')
  const preserved = fs.readFileSync(pathName, 'utf8')
  for (const text of ['Changed locally', 'Edited in Obsidian', 'After approval'])
    assert(preserved.includes(text))
  const { versions } = await call('mirrorReview', { paper: id })
  assert.equal(
    await call('mirrorVersion', { paper: id, prior: versions[0].prior }),
    original + 'After approval',
  )
  save('Hidden', { deletedAt: Date.now() })
  await call('mirrorSync')
  assert.equal((await status()).state, 'paused')
  assert.equal(fs.readFileSync(pathName, 'utf8'), preserved)
  store.patch(id, { deleted: Date.now() })
  await call('mirrorSync')
  assert.equal(fs.readFileSync(pathName, 'utf8'), preserved)
  await assert.rejects(call('mirrorReview', { paper: id }))
})

test('coalescing, external watcher, offline recovery, restart and revocation keep pending edits on the correct side', async (t) => {
  const context = fixture(t)
  const { id, call, enable, save, file, status, open, vault, restartAround } = context
  let { client } = context
  await enable()
  for (let i = 0; i < 50; i++) {
    save('<p>Keystroke ' + i + '</p>')
    client.changed('save', { paper: id, kind: 'note' })
  }
  await waitFor(async () => (await status()).state === 'synced')
  const note = await file()
  assert.match(fs.readFileSync(note, 'utf8'), /Keystroke 49/)
  fs.appendFileSync(note, 'External text')
  await waitFor(async () => (await status()).external)
  const lastWrite = (await status()).updatedAt
  const disconnect = () => fs.renameSync(vault, vault + '.offline')
  // Windows cannot rename the parent of an actively watched directory.
  if (process.platform === 'win32') client = await restartAround(disconnect)
  else disconnect()
  save('While disconnected')
  client.changed('save', { paper: id, kind: 'note' })
  assert((await call('mirrorSync')).error)
  fs.renameSync(vault + '.offline', vault)
  await waitFor(async () => {
    const current = await status()
    return current.state === 'synced' && current.updatedAt > lastWrite
  }, 10000)
  assert.match(fs.readFileSync(note, 'utf8'), /While disconnected/)
  const restored = (await status()).updatedAt
  save('Pending at quit')
  client.changed('save', { paper: id, kind: 'note' })
  client.close()
  const next = open()
  try {
    await waitFor(async () => {
      const current = await next.invoke('connect.mirrorPaper', { paper: id })
      return current.state === 'synced' && current.updatedAt > restored
    })
    const prior = fs.readFileSync(note, 'utf8')
    assert.match(prior, /Pending at quit/)
    assert(prior.includes('External text'))
    save('Never publish this')
    next.changed('save', { paper: id, kind: 'note' })
    await next.invoke('connect.disconnect', { provider: 'vault' })
    await sleep(1300)
    assert.equal(fs.readFileSync(note, 'utf8'), prior)
    await assert.rejects(next.invoke('connect.mirrorReview', { paper: id }))
  } finally {
    next.close()
  }
})

test('a transferred library requires a fresh grant, reuses moved notes and holds diverging versions', async (t) => {
  const { dir, id, store, vault, open, call, enable, save, file, client } = fixture(t)
  save('On both devices')
  await enable()
  await call('mirrorSync')
  const before = await file()
  const newFile = path.join(vault, 'PaperViz/Notes/On the second machine.md')
  fs.renameSync(before, newFile)
  const backup = store.backup()
  assert(!JSON.stringify(backup).includes(vault))
  client.close()
  const device = path.join(dir, 'device')
  const other = new Store(path.join(device, 'Library'))
  const connection = open(other, device)
  try {
    assert.equal(other.restore(backup), 1)
    assert.equal((await connection.invoke('connect.status')).mirror, false)
    await connection.invoke('connect.vault')
    await connection.invoke('connect.mirrorEnable', { allow: true, vault, zh: true })
    const result = await connection.invoke('connect.mirrorSync')
    assert.equal(result.written, 0)
    assert.equal(result.items[0].state, 'synced')
    assert.equal(result.items[0].note, 'PaperViz/Notes/On the second machine.md')
    assert(!fs.existsSync(before))
    other.save(id, 'note', 'main', { html: 'Changed locally' })
    fs.writeFileSync(
      newFile,
      fs.readFileSync(newFile, 'utf8').replace('On both devices', 'Device 1 changed'),
    )
    const conflict = await connection.invoke('connect.mirrorSync')
    assert.equal(conflict.items[0].state, 'conflict')
    assert.match(fs.readFileSync(newFile, 'utf8'), /Device 1 changed/)
  } finally {
    connection.close()
    other.close()
  }
})

test('backup retention is bounded and material from another paper cannot be fetched with a known checksum', async (t) => {
  const { id, enable, save, call } = fixture(t)
  await enable()
  for (let n = 0; n < 7; n++) {
    save('Version ' + n)
    await call('mirrorSync')
  }
  const result = await call('mirrorReview', { paper: id })
  assert.equal(result.versions.length, 3)
  for (const [i, { prior }] of result.versions.entries()) {
    assert((await call('mirrorVersion', { paper: id, prior })).includes('Version ' + (5 - i)))
    await assert.rejects(() => call('mirrorVersion', { paper: 'b'.repeat(64), prior }))
  }
})

test('a path swap, concurrent replacement or revoked grant never clobbers a new file', async (t) => {
  const { dir } = fixture(t)
  const file = path.join(dir, 'Race.md')
  fs.writeFileSync(file, 'Original')
  const original = { text: 'Original', mode: fs.statSync(file).mode & 0o777 }
  let n = 0
  assert.throws(() =>
    publish(file, original, 'Proposed', () => {
      if (++n === 3) fs.writeFileSync(file, 'Concurrent')
    }),
  )
  assert.equal(fs.readFileSync(file, 'utf8'), 'Concurrent')
  assert(
    fs
      .readdirSync(dir)
      .some(
        (name) =>
          name.startsWith('.paperviz-') &&
          fs.readFileSync(path.join(dir, name, 'previous.md'), 'utf8') === 'Original',
      ),
  )
  assert.throws(() => publish(file, original, 'Proposed', () => {}))
  assert.equal(fs.readFileSync(file, 'utf8'), 'Concurrent')
})

test(
  'links and a workspace nested in the original library are denied before automatic writes',
  { skip: process.platform === 'win32' },
  async (t) => {
    const { dir, vault, call, enable, pick, store } = fixture(t)
    const outside = path.join(dir, 'outside')
    fs.mkdirSync(outside)
    fs.symlinkSync(outside, path.join(vault, 'PaperViz'))
    await assert.rejects(enable, /Markdown/)
    assert.deepEqual(fs.readdirSync(outside), [])
    pick(store.root)
    await call('vault')
    await assert.rejects(call('mirrorEnable', { allow: true, vault: store.root }), /outside the library/)
  },
)

test('manual preview preserves Windows line endings and rejects a forged or truncated marker', async (t) => {
  const { id, vault, call } = fixture(t)
  await call('vault')
  const data = { paper: id, id: 'n', title: 'Before', body: 'First' }
  const preview = await call('preview', data)
  await call('write', preview)
  const file = path.join(vault, preview.note)
  fs.writeFileSync(file, preview.after.replaceAll('\n', '\r\n'))
  const next = await call('preview', { ...data, title: 'Renamed', body: 'Windows update' })
  assert.equal(next.note, preview.note)
  await call('write', next)
  assert(!next.after.match(/(?<!\r)\n/))
  fs.writeFileSync(file, next.after.slice(0, -8))
  await assert.rejects(call('preview', data), /External edit/)
})

test('Zotero parent metadata is verified from the server, never derived from stale renderer state', async (t) => {
  const { id, dir } = fixture(t)
  const file = path.join(dir, 'Chosen.pdf')
  fs.writeFileSync(file, sample)
  const calls = []
  const parent = {
    key: 'AABBCCDD',
    version: 8,
    data: {
      itemType: 'journalArticle',
      title: 'Updated title',
      creators: [{ name: 'Author' }],
      DOI: '10.1234/example',
      extra: 'Citation Key: Smith2026',
    },
  }
  const attachment = {
    key: '12345678',
    version: 4,
    data: { itemType: 'attachment', parentItem: parent.key, contentType: 'application/pdf' },
  }
  let server = 'serverA',
    picked = 0
  const z = createZotero({
    electron: {
      dialog: {
        showOpenDialog: async () => {
          picked++
          return { filePaths: [file] }
        },
      },
    },
    request: async (url, options) => {
      assert.equal(options.method, 'GET')
      calls.push(options.headers)
      const data = url.includes('/top?')
        ? [parent]
        : url.endsWith('/' + parent.key)
          ? parent
          : url.includes('children?')
            ? [attachment]
            : attachment
      return new Response(JSON.stringify(data), {
        headers: { 'Zotero-Server-ID': server, 'Zotero-API-Version': '3' },
      })
    },
  })
  const [row] = await z.search({ q: 'title' })
  const [pdf] = await z.attachments(row)
  const result = await z.attachment(pdf)
  assert.equal(result.title, 'Updated title')
  assert.equal(result.author, 'Author')
  assert.equal(result.sha256, id)
  assert.equal(result.doi, parent.data.DOI)
  assert.equal(result.citationKey, 'Smith2026')
  assert.equal(result.parentVersion, 8)
  assert.equal(result.server, 'serverA')
  assert(calls.slice(1).every((request) => request['Zotero-Server-ID'] === 'serverA'))
  await assert.rejects(z.attachment({ ...pdf, parent: 'XYXYXYXY' }), /changed/)
  server = 'serverB'
  await assert.rejects(z.attachment(pdf), /changed/)
  assert.equal(picked, 1)
})

for (const interruptAt of ['prepared', 'displaced', 'linked', 'published']) {
  test(
    'worker crash after ' +
      interruptAt +
      ' retains manuscript and never silently restores a missing destination',
    async (t) => {
      const { Worker } = require('node:worker_threads')
      const { dir, id, store, vault, enable, call, save, file, client, open } = fixture(t)
      save('Original text')
      const starting = once(process, 'worker')
      await enable()
      await call('mirrorSync')
      const [initialWorker] = await starting
      const output = await file()
      fs.appendFileSync(output, 'A researcher’s addition')
      const old = fs.readFileSync(output, 'utf8')
      // close() posts a message. Let the setup worker release the SQLite
      // ledger before starting the separate worker we deliberately crash.
      const stopped = once(initialWorker, 'exit')
      client.close()
      assert.deepEqual(await stopped, [0])
      save('New version')
      const root = path.join(dir, 'connections')
      const grant = JSON.parse(fs.readFileSync(path.join(root, 'providers.json'))).mirror
      const worker = new Worker(require.resolve('../../desktop/connect/mirror-worker.cjs'), {
        workerData: {
          library: path.join(store.root, 'library.sqlite'),
          root,
          vault,
          grant,
          cancelled: new SharedArrayBuffer(4),
          interruptAt,
        },
        execArgv: ['--require', require.resolve('./knowledge-fault.cjs')],
      })
      const done = new Promise((resolve, reject) => {
        worker.on('error', reject)
        worker.on('exit', resolve)
        worker.on('message', (message) => {
          if (message.id === 1) {
            worker.terminate()
            reject(Error('missed real fault boundary ' + interruptAt))
          }
        })
      })
      worker.postMessage({ op: 'sync', id: 1 })
      assert.equal(await done, 75)
      const restarted = open()
      const request = (op, data) => restarted.invoke('connect.' + op, data)
      try {
        const result = await request('mirrorSync')
        assert.equal(result.error, '')
        if (interruptAt === 'displaced') {
          assert.equal(result.items[0].state, 'missing')
          assert(!fs.existsSync(output))
          const review = await request('mirrorReview', { paper: id })
          assert.equal(review.recoverable, true)
          await assert.rejects(() => request('mirrorRecover', { paper: id }))
          fs.writeFileSync(output, 'A later unrelated file.')
          await assert.rejects(() => request('mirrorRecover', { paper: id, confirm: true }))
          assert.equal(fs.readFileSync(output, 'utf8'), 'A later unrelated file.')
          fs.unlinkSync(output)
          await request('mirrorRecover', { paper: id, confirm: true })
          assert.equal(fs.readFileSync(output, 'utf8'), old)
          assert.equal((await request('mirrorSync')).items[0].state, 'conflict')
          assert.equal(fs.readFileSync(output, 'utf8'), old)
        } else {
          assert.equal(result.items[0].state, 'synced')
          assert.match(fs.readFileSync(output, 'utf8'), /New version/)
        }
        assert.equal(fs.lstatSync(output).nlink, 1)
        assert(!fs.readdirSync(path.dirname(output)).some((name) => name.startsWith('.paperviz-')))
        assert.match(fs.readFileSync(output, 'utf8'), /A researcher’s addition/)
        const { versions } = await request('mirrorReview', { paper: id })
        assert.equal(await request('mirrorVersion', { paper: id, prior: versions[0].prior }), old)
      } finally {
        restarted.close()
      }
    },
  )
}

test('translated highlights distinguish text layers, protect old marks without IDs and keep private translation caches out of the vault', async (t) => {
  const { id, store, file, enable, call } = fixture(t)
  const marks = [
    { page: 1, text: '一个旧标注', translationKey: 'zh-1-0' },
    {
      page: 2,
      id: 'ocr',
      text: '图上的说明',
      source: 'The label on the diagram.',
      translationKey: 'zh-2-3',
      ocrActive: true,
    },
    { page: 3, id: 'normal', text: 'Research outcome', source: 'not a selected source' },
  ]
  store.save(id, 'marks', 'all', { items: marks })
  store.save(id, 'tr', 'all', {
    items: { 'zh-1-0': 'unselected cached value' },
    glossary: 'private glossary',
  })
  await enable()
  await call('mirrorSync')
  const path = await file()
  const initial = fs.readFileSync(path, 'utf8')
  assert(initial.includes('**识别文字** · The label on the diagram.'))
  assert(initial.includes('**译文** · 图上的说明'))
  assert(initial.includes('[p. 1](paperviz://open/' + id + '?page=1)'))
  assert(!initial.includes('?page=1&text='))
  assert(initial.includes('?page=2&text=The%20label%20on%20the%20diagram.'))
  assert(!/unselected cached value|private glossary|not a selected source/.test(initial))
  fs.appendFileSync(path, '\n新写的比较问题。\n')
  // Restoring provenance must not turn a pre-UUID mark into a deletion.
  marks[0].source = 'A previously unanchored observation.'
  store.save(id, 'marks', 'all', { items: marks })
  await call('mirrorSync')
  const updated = fs.readFileSync(path, 'utf8')
  assert(section(updated, id).valid)
  assert(updated.includes('**原文** · A previously unanchored observation.'))
  assert(updated.endsWith('新写的比较问题。\n'))
})

test('local sync preview counts exactly what the writer can generate without visiting the vault', async (t) => {
  const { vault, store, id, call, save } = fixture(t)
  const preview = require('../../desktop/connect/mirror-preview.cjs').service(store.root)
  t.after(() => preview.stop())
  let serial = 0
  const read = (paper) => preview.run({ request:'scope-'+ ++serial, paper, zh:false })
  save('<p>Independent observation.</p><img src="data:image/png;base64,' + png + '">', {archived:true})
  store.save(id,'note','gone',{html:'deleted-item',deletedAt:7})
  store.save(id,'note','empty',{html:'<p><br></p>'})
  store.save(id,'chat','answer',{messages:[{role:'assistant',content:'private-chat'}]})
  store.save(id,'history','lens-v1',{entries:[{text:'dictionary-log'}]})
  store.save(id,'marks','all',{items:[{text:'A translated excerpt',translationKey:'x',page:2,source:'Source sentence'}]})
  const bad=store.importPDF(Buffer.from('%PDF-bad-image'),'Damaged.pdf').id
  const trashed=store.importPDF(Buffer.from('%PDF-trash'),'Discarded.pdf').id
  store.save(bad,'note','a',{html:'<img src="data:image/png;base64,QUFB">'})
  store.save(trashed,'note','a',{html:'trashed'})
  store.patch(trashed,{deleted:1})
  const list = await read()
  assert.deepEqual(list.totals,{notes:1,archived:1,marks:1})
  assert.equal(list.rows.length,1)
  assert.equal(list.rows[0].images,1)
  assert(!JSON.stringify(list).includes('observation'))
  assert.deepEqual(list.failed,[bad])
  const item=await read(id)
  assert.equal(item.shortened,false)
  assert.match(item.body,/Independent observation/)
  assert.match(item.body,/Source sentence/)
  assert.match(item.body,/A translated excerpt/)
  assert.doesNotMatch(item.body,/private-chat|deleted-item|dictionary-log|base64/)
  assert.equal(await read(trashed),null)
  const prior = read()
  const latest = read(id)
  assert.deepEqual(await prior,{cancelled:true})
  assert.equal((await latest).body,item.body)
  assert.equal((await call('status')).mirror,false)
  assert.deepEqual(fs.readdirSync(vault),[])
  const { snapshot, render, nameOf } = require('../../desktop/connect/reading-note.cjs')
  const actual=snapshot(store.db,id)
  assert.equal(render(actual,nameOf(actual),false).body,item.body)
  // The writer needs the flag to suppress active-editor links for archived notes.
  const main = actual.notes.find((note) => note.id === 'main')
  assert.equal(main.archived, true)
  assert.doesNotMatch(item.body, /Open this note|打开这份便笺/)
  const active = render({ ...actual, notes: [{ ...main, archived: false }] }, nameOf(actual), false)
  assert.match(active.body, /Open this note/)
})

test('the preview follows the language of the grant and keeps legacy title-only notes readable without an editor link',async t=>{
  const {store,id,enable,call,file,save}=fixture(t)
  store.save(id,'note','legacy',{title:'Earlier title',createdAt:1})
  save('<p>A current note</p>',{createdAt:2})
  assert.equal((await call('status')).mirrorLanguage,null)
  await enable()
  await call('mirrorSync')
  const status=await call('status')
  assert.equal(status.mirrorLanguage,'zh')
  const {inspect}=require('../../desktop/connect/mirror-preview.cjs')
  const {body}=inspect(store.db,{paper:id,zh:status.mirrorLanguage==='zh'})
  assert.match(body,/Earlier title/)
  assert.match(body,/打开这份便笺/)
  assert.equal(body.match(/\?note=/g).length,1)
  assert(fs.readFileSync(await file(),'utf8').includes(body))
  await call('mirrorDisable')
  assert.equal((await call('status')).mirrorLanguage,null)
})

test('each mirrored excerpt gets its own source text without replacing a pre-UUID highlight', async (t) => {
  const { id, store, file, enable, call } = fixture(t)
  const pages = [3, 4, 6]
  const rects = [3, 3, 4, 6, 6].map((page) => ({ page }))
  const text = '证据🧪 second & third 结尾'
  const mark = { page: 3, text, rects }
  const write = () => store.save(id, 'marks', 'all', { items: [mark] })
  write()
  await enable()
  await call('mirrorSync')
  const note = await file()
  const sources = () => {
    const content = fs.readFileSync(note, 'utf8')
    assert(section(content, id).valid)
    return [...content.matchAll(/\[p\. (\d+)\]\((paperviz:\/\/open\/[^)]+)\)/g)].map(
      ([, label, link]) => {
        const url = new URL(link)
        assert.equal(url.pathname, '/' + id)
        assert.equal(label, url.searchParams.get('page'))
        return [+label, url.searchParams.get('text')]
      },
    )
  }
  const bare = pages.map((page) => [page, null])
  assert.deepEqual(sources(), bare)
  fs.appendFileSync(note, '\n不要覆盖我的问题。\n')
  mark.sourcePages = pages
  mark.pageBreaks = [text.indexOf('second'), text.indexOf('结尾')]
  write()
  await call('mirrorSync')
  assert.deepEqual(sources(), [[3, '证据🧪'], [4, 'second & third'], [6, '结尾']])
  mark.pageBreaks[0] = 3 // A corrupted offset splits a surrogate pair
  write()
  await call('mirrorSync')
  assert.deepEqual(sources(), bare)
  assert(fs.readFileSync(note, 'utf8').endsWith('不要覆盖我的问题。\n'))
})

test('on-demand additions return only inert text below the verified paper, never a stale path', async (t) => {
  const { vault, id, call, enable, status, save, file } = fixture(t)
  save('<p>PRIVATE MANAGED TEXT</p>')
  await enable()
  await call('mirrorSync')
  const { note } = await status()
  const pathName = await file()
  const read = (change = {}) => call('mirrorAdditions', { vault, paper: id, note, ...change })
  await assert.rejects(read()) // A synced file alone is not a changed note.
  const initial = fs.readFileSync(pathName, 'utf8')
  const prefix = 'Unrelated header\n'
  const inert = '<img src="https://example.invalid/private"> [local](paperviz://open/ignored)'
  const external = prefix + initial + '读者先写的问题。\n' + inert
  fs.writeFileSync(pathName, external)
  await call('mirrorSync')
  const item = await read()
  assert.equal(item.paper, id)
  assert.equal(item.note, note)
  assert.equal(item.shortened, false)
  assert.equal(item.text, '## 我的思考\n\n读者先写的问题。\n' + inert)
  assert(!JSON.stringify(item).includes('MANAGED'))
  assert.equal(fs.readFileSync(pathName, 'utf8'), external)
  await assert.rejects(read({ vault: vault + '-other' }))
  await assert.rejects(read({ paper: 'a'.repeat(64) }))
  await assert.rejects(read({ note: 'PaperViz/Notes/Not the same.md' }))
  const changed = external.replace('MANAGED', 'MODIFIED')
  fs.writeFileSync(pathName, changed)
  await assert.rejects(read())
  assert.equal(fs.readFileSync(pathName, 'utf8'), changed)
  await call('mirrorDisable')
  await assert.rejects(read())
})

test('a long external note remains intact when the snapshot stops at a Unicode boundary', async (t) => {
  const { vault, id, call, enable, status, save, file } = fixture(t)
  save('<p>Long note</p>')
  await enable()
  await call('mirrorSync')
  const { note } = await status()
  const filename = await file()
  const prefix = '## 我的思考\n\n'
  const appendix = 'x'.repeat(32767 - prefix.length) + '🧪 still on disk'
  fs.appendFileSync(filename, appendix)
  await call('mirrorSync')
  const response = await call('mirrorAdditions', { paper: id, note, vault })
  assert(response.shortened && response.text.isWellFormed())
  assert.equal(response.text, (prefix + appendix).slice(0, 32767))
  assert(fs.readFileSync(filename, 'utf8').endsWith(appendix))
})

test('catalog recognizes a managed ID split across either read boundary without inventing line starts', async (t) => {
  const { vault } = fixture(t)
  const folder = path.join(vault, 'PaperViz/Notes')
  fs.mkdirSync(folder, { recursive: true })
  const { catalog } = require('../../desktop/connect/mirror-files.cjs')
  const write = (name, key, start, line = true) => {
    const prefix = 'x'.repeat(start - 1) + (line ? '\n' : ' ')
    const marker = '<!-- paperviz:' + key.repeat(64) + ':' + '0'.repeat(64) + ' -->'
    fs.writeFileSync(path.join(folder, name + '.md'), prefix + marker)
  }
  write('first', 'a', 8192 - 20)
  write('second', 'b', 8192 + 65536 - 2)
  write('copy', 'b', 18)
  write('inline', 'c', 8192 - 80, false)
  write('inside', 'd', 8192, false)
  write('aligned', 'e', 8192)
  const ids = await catalog(vault, () => {})
  assert.equal(ids.get('a'.repeat(64)), 'PaperViz/Notes/first.md')
  assert.equal(ids.get('e'.repeat(64)), 'PaperViz/Notes/aligned.md')
  assert.equal(ids.get('b'.repeat(64)), null)
  assert.equal(ids.size, 3)
})

test('catalog stops before opening, reading or reporting a note after revocation', async (t) => {
  const { vault, id } = fixture(t)
  const { catalog, blocked } = require('../../desktop/connect/mirror-files.cjs')
  const file = path.join(vault, 'PaperViz', 'note.md')
  fs.mkdirSync(path.dirname(file))
  fs.writeFileSync(file, '<!-- paperviz:' + id + ':' + '0'.repeat(64) + ' -->')
  let steps, handle
  const { lstat } = fs.promises
  const { openSync, readSync } = fs
  t.mock.method(fs.promises, 'lstat', async (...args) => {
    const stat = await lstat(...args)
    if (args[0] === file) steps.push('target')
    return stat
  })
  t.mock.method(fs, 'openSync', (...args) => {
    const fd = openSync(...args)
    if (args[0] === file) {
      handle = fd
      steps.push('open')
    }
    return fd
  })
  t.mock.method(fs, 'readSync', (...args) => {
    const size = readSync(...args)
    if (args[0] === handle) steps.push('read')
    return size
  })
  const phases = ['target', 'open', 'read']
  for (const revokeAt of phases) {
    steps = []
    handle = undefined
    const guard = () => {
      if (steps.includes(revokeAt)) throw blocked()
    }
    await assert.rejects(catalog(vault, guard, () => steps.push('visit')), blocked())
    assert.deepEqual(steps, phases.slice(0, phases.indexOf(revokeAt) + 1))
  }
})

test('a second path appearing after review invalidates approval without touching either copy', async (t) => {
  const { id, save, enable, call, file } = fixture(t)
  save('Original observation')
  await enable()
  await call('mirrorSync')
  const source = await file()
  const edit = fs.readFileSync(source, 'utf8').replace('Original observation', 'New question')
  fs.writeFileSync(source, edit)
  save('Local observation')
  await call('mirrorSync')
  const review = await call('mirrorReview', { paper: id })
  assert(review.approval)
  const copy = path.join(path.dirname(source), 'Separate copy.md')
  fs.writeFileSync(copy, edit + 'Independent changes')
  const result = await call('mirrorResolve', review)
  assert.equal(result.state, 'conflict')
  assert.equal(fs.readFileSync(source, 'utf8'), edit)
  assert.equal(fs.readFileSync(copy, 'utf8'), edit + 'Independent changes')
})

test('duplicate review bounds path disclosure and cannot choose a file on the reader’s behalf', async (t) => {
  const { id, save, enable, call, file, status } = fixture(t)
  save('Managed material')
  await enable()
  await call('mirrorSync')
  const primary = await file()
  const snapshot = fs.readFileSync(primary, 'utf8')
  for (let n = 0; n < 13; n++) {
    fs.writeFileSync(path.join(path.dirname(primary), 'copy-' + n + '.md'), snapshot + 'personal text')
  }
  fs.writeFileSync(path.join(path.dirname(primary), 'unrelated.md'), 'Separate personal notes')
  await call('mirrorSync')
  assert((await status()).duplicateTitle)
  const details = await call('mirrorReview', { paper: id })
  assert.equal(details.total, 14)
  assert.equal(details.copies.length, 12)
  assert.equal(new Set(details.copies).size, 12)
  assert(!details.approval && !details.current)
  assert.doesNotMatch(JSON.stringify(details), /personal text|Managed material|unrelated.md/)
  assert.equal(fs.readFileSync(primary, 'utf8'), snapshot)
})
