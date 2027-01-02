'use strict'
const assert = require('node:assert/strict')
const test = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { setTimeout: delay } = require('node:timers/promises')
const { create } = require('../../desktop/connect/index.cjs')
const { Store } = require('../../desktop/store.cjs')
const { inspect } = require('../../desktop/connect/mirror-preview.cjs')
const { section } = require('../../desktop/connect/vault.cjs')
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC0lEQVR42mP8/x8AAwMCAO+jRz0AAAAASUVORK5CYII='
const source = fs.readFileSync(path.resolve(__dirname, '../../sample/The-Reading-Gap.pdf'))
const read = (file) => fs.readFileSync(file, 'utf8')
function fixture(t) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'pv-auto-')))
  const old = process.env.PV_HOME
  process.env.PV_HOME = dir
  const store = new Store(path.join(dir, 'Library'))
  const { id } = store.importPDF(source, 'Source.pdf')
  const selected = { canceled: true }
  const opened = []
  const shell = {
    openExternal: async (url) => opened.push(url),
    openPath: async (root) => {
      opened.push(root)
      return ''
    },
  }
  const open = (db = store) =>
    create({
      dir,
      store: db,
      electron: { dialog: { showOpenDialog: async () => selected }, shell },
      send: () => {},
    })
  let app = open()
  const call = (op, data) => app.invoke('connect.' + op, data)
  const restart = async (db, whileClosed) => {
    app.close()
    await delay(50)
    whileClosed?.()
    app = open(db)
  }
  const register = (...paths) => {
    fs.mkdirSync(path.join(dir, 'appData/obsidian'), { recursive: true })
    fs.writeFileSync(
      path.join(dir, 'appData/obsidian/obsidian.json'),
      JSON.stringify({
        vaults: paths.map((root, i) => ({ path: root, ts: 199 - i })),
      }),
    )
  }
  const plan = async () => (await call('workspacePlans')).options[0]
  const enable = async (layout = 'flat', item) =>
    call('workspaceEnable', { allow: true, layout, ticket: (item || (await plan())).ticket, zh: true })
  const changed = (...args) => app.changed(...args)
  t.after(async () => {
    app.close()
    store.close()
    if (old === undefined) delete process.env.PV_HOME
    else process.env.PV_HOME = old
    await delay(50)
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  })
  return { dir, store, id, selected, opened, call, plan, enable, restart, register, changed }
}

test('first run is read-only until approval; creates and verifies an independent Markdown library', async (t) => {
  const { dir, store, id, call, plan, enable, restart, opened, changed } = fixture(t)
  const { root, ticket, independent } = await plan()
  assert(independent)
  assert.equal(root, path.join(dir, 'PaperViz Library'))
  assert(!fs.existsSync(root))
  await assert.rejects(call('workspaceEnable', { ticket, layout: 'flat' }))
  await assert.rejects(
    call('workspaceEnable', { ticket: 'copy', allow: true, layout: 'flat', vault: root }),
  )
  await assert.rejects(call('workspaceEnable', { ticket, allow: true, layout: '../outside' }))
  await call('save', { mirror: true, vault: root })
  assert(!fs.existsSync(root))
  // An untouched built-in guide has no place in the user's research archive.
  store.importPDF(Buffer.from('%PDF-sample guide'), 'Guide.pdf', { guide: true })
  const preview = inspect(store.db, { layout: 'flat', zh: true })
  assert.equal(preview.rows.length, 1)
  assert.equal(preview.rows[0].id, id)
  assert(!fs.existsSync(root))
  const { workspaceLayout, vault, mirror } = await enable()
  assert.equal(vault, root)
  assert.equal(workspaceLayout, 'flat')
  assert(mirror)
  const area = path.join(vault, 'PaperViz')
  assert.deepEqual(fs.readdirSync(area).sort(), [
    'Attachments',
    'Images',
    'Notes',
    'Papers',
    'Start.md',
    'Templates',
    'Topics',
  ])
  assert.match(read(path.join(area, 'Start.md')), /Library.base/)
  assert.match(read(path.join(area, 'Papers/Library.base')), /paperviz-id/)
  assert.match(read(path.join(area, 'Templates/Topic.md')), /研究主题/)
  const rows = await call('mirrorSync')
  assert.equal(rows.items.length, 1)
  const file = path.join(vault, rows.items[0].note)
  assert.match(read(file), new RegExp('paperviz://open/' + id + '[?]page=1'))
  fs.appendFileSync(file, '\nMy earlier thoughts.\n')
  store.patch(id, { metadata: { page: 7, anchor: { text: 'private anchor' } } })
  changed('patch', { id, patch: { metadata: { page: 7 } } })
  // The worker moves the previous note aside before publishing the new revision.
  // Wait for its receipt instead of opening the path in the middle of the move.
  const previous = rows.items[0].updatedAt
  for (let n = 0; n < 100; n++) {
    const current = await call('mirrorPaper', { paper: id })
    if (current.state === 'synced' && current.updatedAt > previous) break
    await delay(70)
  }
  const updated = read(file)
  assert.match(updated, /[?]page=7\)/)
  assert.doesNotMatch(updated, /private anchor/)
  assert(updated.endsWith('My earlier thoughts.\n'))
  assert(section(updated, id).valid)
  await call('workspaceReveal')
  await call('obsidian', { note: rows.items[0].note })
  assert.deepEqual(opened, [vault, 'obsidian://open?path=' + encodeURIComponent(file)])
  await restart()
  assert.equal((await call('status')).workspaceLayout, 'flat')
  assert.equal((await call('mirrorSync')).written, 0)
  const content = read(file)
  await call('disconnect', { provider: 'vault' })
  store.patch(id, { metadata: { page: 4 } })
  await call('mirrorSync')
  assert.equal(read(file), content)
  assert.equal((await call('status')).mirror, false)
})

test('detect existing setup before recency, keep all handwritten content, track moves and avoid duplicate files on reinstall', async (t) => {
  const { dir, store, id, call, plan, enable, restart, register } = fixture(t)
  const old = path.join(dir, 'Old vault'),
    recent = path.join(dir, 'New vault')
  register(path.join(dir, 'Offline'), recent, old)
  fs.mkdirSync(recent)
  const templates = path.join(old, 'PaperViz/Templates')
  fs.mkdirSync(templates, { recursive: true })
  const before = path.join(templates, 'Reading.md')
  fs.writeFileSync(before, 'User template')
  fs.writeFileSync(path.join(old, 'PaperViz/Start.md'), 'Original note')
  const item = await plan()
  assert(item.reuse && item.root === old)
  assert.equal(fs.readdirSync(recent).length, 0)
  store.set('folders', [{ id: 'topic', name: 'Synthesis / Review #2' }])
  store.patch(id, {
    metadata: { folder: 'topic', page: 2, zotero: { parent: 'ABCD2345', key: 'FILE6789', sha256: id } },
  })
  store.save(id, 'note', 'one', {
    title: 'An observation',
    html: '<p>Question</p><img src="data:image/png;base64,' + png + '">',
  })
  store.save(id, 'chat', 'one', { messages: [{ content: 'Private transcript' }] })
  await enable('topic', item)
  assert.equal(read(before), 'User template')
  assert.equal(read(path.join(old, 'PaperViz/Start.md')), 'Original note')
  const row = (await call('mirrorSync')).items[0]
  assert.match(row.note, /^PaperViz\/Notes\/Topic - Synthesis - Review -2 /)
  const note = path.join(old, row.note)
  const content = read(note)
  assert.equal(content.includes('Private transcript'), false)
  assert.match(content, /zotero:\/\/select\/library\/items\/ABCD2345/)
  assert.match(content, /\.\.\/\.\.\/Images\/[a-f0-9]{64}\.png/)
  assert.equal(fs.readdirSync(path.join(old, 'PaperViz/Images')).length, 1)
  const moved = path.join(old, 'PaperViz/Notes/Renamed.md')
  fs.renameSync(note, moved)
  fs.appendFileSync(moved, '\nDo not touch.\n')
  const next = (await call('mirrorSync')).items[0]
  assert.equal(next.note, 'PaperViz/Notes/Renamed.md')
  assert.match(read(moved), /\.\.\/Images\//)
  await call('disconnect', { provider: 'vault' })
  await restart()
  fs.rmSync(path.join(dir, 'connections/reading-notes.sqlite'), { force: true })
  await enable('topic')
  assert.equal((await call('mirrorSync')).items[0].note, next.note)
  assert(read(moved).endsWith('Do not touch.\n'))
  assert.equal(fs.existsSync(note), false)
  assert.equal(read(before), 'User template')
})

test('native selection remains manual, old grants keep their scope until explicit upgrade', async (t) => {
  const { dir, store, id, selected, call, enable, restart } = fixture(t)
  const folder = path.join(dir, 'Personal')
  fs.mkdirSync(folder)
  await call('vault')
  assert.equal((await call('status')).vault, '')
  Object.assign(selected, { canceled: false, filePaths: [folder] })
  await call('vault')
  assert.deepEqual(fs.readdirSync(folder), [])
  await call('mirrorEnable', { allow: true, vault: folder, zh: false })
  await restart()
  assert.equal((await call('status')).workspaceLayout, '')
  assert.equal((await call('mirrorSync')).items.length, 0)
  store.save(id, 'note', 'one', { html: '<p>Earlier</p>' })
  const note = path.join(folder, (await call('mirrorSync')).items[0].note)
  fs.appendFileSync(note, 'Written outside.\n')
  store.patch(id, { metadata: { page: 2 } })
  assert.equal((await call('mirrorSync')).written, 0)
  await enable()
  await call('mirrorSync')
  assert.equal((await call('status')).mirrorLanguage, 'en')
  assert.match(read(note), /Resume on p. 2/)
  assert(read(note).endsWith('Written outside.\n'))
  const prior = read(note)
  const replacement = path.join(dir, 'Second')
  fs.mkdirSync(replacement)
  selected.filePaths = [replacement]
  await call('vault')
  assert.equal((await call('status')).mirror, false)
  await enable()
  await call('mirrorSync')
  store.patch(id, { metadata: { page: 5 } })
  await call('mirrorSync')
  assert.equal(read(note), prior)
  assert.match(read(path.join(replacement, (await call('mirrorPaper', { paper: id })).note)), /page=5/)
})

test('a disconnected drive or changed PaperViz library pauses writes until reauthorized', async (t) => {
  const { dir, store, call, plan, enable, restart } = fixture(t)
  const { vault } = await enable()
  await call('mirrorSync')
  // Windows holds the watched directory while the vault watcher is running.
  await restart(store, () => fs.renameSync(vault, vault + ' offline'))
  assert((await call('mirrorSync')).error)
  const missing = await plan()
  assert(missing.saved && missing.unavailable)
  assert(!fs.existsSync(vault))
  fs.renameSync(vault + ' offline', vault)
  assert.equal((await call('mirrorSync')).error, '')
  const other = new Store(path.join(dir, 'Another library'))
  try {
    other.importPDF(Buffer.from('%PDF-example'), 'Another.pdf')
    await restart(other)
    assert.match((await call('mirrorSync')).error, /Location changed/)
    assert((await plan()).repair)
    await enable()
    assert.equal((await call('mirrorSync')).error, '')
  } finally {
    await restart(store)
    other.close()
  }
})

test('stale discovery, cancellation, unsafe folders and rejected filesystem permissions leave no grant', async (t) => {
  const { dir, call, plan, enable, register } = fixture(t)
  const folder = path.join(dir, 'Active')
  fs.mkdirSync(folder)
  register(folder)
  const stale = await plan()
  fs.renameSync(folder, folder + ' old')
  fs.mkdirSync(folder)
  await assert.rejects(enable('flat', stale), /changed/)
  assert.deepEqual(fs.readdirSync(folder), [])
  const fresh = await plan()
  const pending = enable('flat', fresh)
  await call('workspaceCancel', { ticket: fresh.ticket })
  await assert.rejects(pending)
  assert.equal((await call('status')).mirror, false)
  assert.deepEqual(fs.readdirSync(folder), [])
  if (process.platform !== 'win32') {
    const outside = path.join(dir, 'Separate')
    fs.mkdirSync(outside)
    fs.mkdirSync(path.join(folder, 'PaperViz'))
    fs.symlinkSync(outside, path.join(folder, 'PaperViz/Images'))
    await assert.rejects(enable(), /Markdown/)
    assert.deepEqual(fs.readdirSync(outside), [])
    fs.unlinkSync(path.join(folder, 'PaperViz/Images'))
  }
  const original = fs.promises.access
  t.mock.method(fs.promises, 'access', async (file, mode) => {
    if (file === folder) throw Object.assign(Error('blocked'), { code: 'EACCES' })
    return original(file, mode)
  })
  const candidates = await call('workspacePlans')
  assert(candidates.options.find((o) => o.root === folder).unavailable)
  assert.equal((await call('status')).mirror, false)
})

test('both sides of a comparison find one note without copying its contents or overwriting reflections', async (t) => {
  const { store, id, enable, call, changed } = fixture(t)
  const b = store.importPDF(Buffer.from('%PDF-other'), 'other.pdf', { title: 'Other [source]' })
  const { vault } = await enable()
  const original = (await call('mirrorSync')).items.find((i) => i.paper === b.id)
  const dest = path.join(vault, original.note)
  fs.appendFileSync(dest, 'Handwritten tail')
  const note = {
    id: 'pair-one',
    title: 'Test',
    html: '<p>One interpretation</p>',
    linkedPapers: [b.id, b.id],
  }
  store.save(id, 'note', note.id, note)
  changed('save', { paper: id, kind: 'note' })
  const other = (await call('mirrorSync')).items.find((i) => i.paper === id)
  const uri = require('../../desktop/note-link.cjs').link(id, note.id)
  assert(read(dest).includes(uri))
  assert(read(dest).includes('paperviz://open/' + id + '?page=1'))
  assert(read(path.join(vault, other.note)).includes('paperviz://open/' + b.id + '?page=1'))
  assert(!read(dest).includes('One interpretation'))
  assert(read(dest).endsWith('Handwritten tail'))
  assert(!inspect(store.db, { paper: b.id, zh: false })?.body?.includes(uri))
  store.save(id, 'note', note.id, { ...note, linkedPapers: [] })
  changed('save', { paper: id, kind: 'note' })
  for (let n = 0; n < 60 && read(dest).includes(uri); n++) await delay(100)
  assert(!read(dest).includes(uri))
  assert(read(dest).endsWith('Handwritten tail'))
})

test('managed workspace archives without moving handwriting, restores in place, and accepts a reviewed text edit', async (t) => {
  const { call, plan, id, store, restart } = fixture(t)
  const { ticket, root } = await plan()
  store.save(id, 'note', 'n', { title: 'Reading', html: '<p>Small paragraph</p>', createdAt: 123 })
  await call('workspaceEnable', { ticket, layout: 'flat', allow: true, manage: true, zh: true })
  await call('mirrorSync')
  const { note } = await call('mirrorPaper', { paper: id })
  const file = path.join(root, note)
  fs.appendFileSync(file, '\nHandwriting survives.\n')
  store.organize([id], 'trash')
  await call('mirrorSync')
  assert.match(read(file), /paperviz-archived: true/)
  assert.match(read(file), /已归档/)
  assert(read(file).endsWith('Handwriting survives.\n'))
  await restart()
  store.organize([id], 'restore')
  await call('mirrorSync')
  assert(!read(file).includes('paperviz-archived: true'))
  assert(read(file).endsWith('Handwriting survives.\n'))
  fs.writeFileSync(file, read(file).replace('Small paragraph', 'External correction'))
  await call('mirrorSync')
  const review = await call('mirrorReview', { paper: id })
  assert(review.take)
  await assert.rejects(call('mirrorTake', { paper: id, approval: review.approval }))
  const result = await call('mirrorTake', { paper: id, approval: review.approval, confirm: true })
  assert.equal(result.state, 'synced')
  assert.equal(store.records(id).note[0].html, '<p>External correction</p>')
  assert.equal(store.records(id).revision[0].html, '<p>Small paragraph</p>')
  assert(read(file).includes('Handwriting survives.'))
})
