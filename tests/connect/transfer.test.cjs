'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { Store } = require('../../desktop/store.cjs')
const { create } = require('../../desktop/connect/index.cjs')
const sample = fs.readFileSync(path.resolve(__dirname, '../../sample/The-Reading-Gap.pdf'))
function isolated(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-move-'))
  const db = new Store(root)
  t.after(() => {
    db.close()
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 })
  })
  return db
}
test('a transfer preserves figure evidence, notes and interrupted answers but excludes connection and selection grants', async (t) => {
  const from = isolated(t)
  const to = isolated(t)
  const { id } = from.importPDF(sample, 'fixture.pdf')
  from.set('selection', { paper: id, text: 'private-synthetic-share-only' })
  const connection = create({
    dir: from.root,
    electron: {
      safeStorage: {
        isEncryptionAvailable: () => true,
        encryptString: () => Buffer.from('synthetic-protected-key'),
      },
    },
    send: () => {},
  })
  try {
    await connection.invoke('connect.save', {
      provider: 'api',
      api: { base: 'https://test.example/v1', key: 'synthetic-key', model: 'fixture' },
      linked: true,
      choices: { claude: { enabled: true, model: 'example' } },
    })
  } finally {
    connection.close()
  }
  const pin = {
    id: 'custom-pin',
    paper: id,
    page: 3,
    text: 'My label',
    pinTitle: 'My label',
    sourceText: 'Fig. 1.',
    imageScope: 'figure',
  }
  from.save(id, 'pins', 'all', { items: [pin] })
  from.set('pin', pin)
  from.save(id, 'note', 'n', { title: 'Evidence', html: '<p>Keep the source</p>' })
  from.save(id, 'chat', 'chat-a', {
    messages: [
      { role: 'user', content: 'Where?' },
      { role: 'assistant', content: 'Draft', partial: true, model: 'fixture' },
    ],
  })
  const pack = from.backup()
  assert(!pack.rows.settings.some((row) => row.key === 'selection'))
  const wire = JSON.stringify(pack)
  assert(!wire.includes('private-synthetic-share-only'))
  assert(!wire.includes('synthetic-key'))
  assert(!wire.includes(Buffer.from('synthetic-protected-key').toString('base64')))
  assert(!wire.includes('test.example/v1'))
  assert.equal(to.restore(JSON.parse(wire)), 1)
  assert.equal(to.get('selection'), undefined)
  assert.deepEqual(to.get('pin'), pin)
  assert.deepEqual(to.records(id).pins[0].items, [pin])
  assert.equal(to.records(id).chat[0].messages.at(-1).partial, true)
  assert.equal(to.records(id).note[0].title, 'Evidence')
  const next = create({ dir: to.root, electron: {}, send: () => {} })
  try {
    const cfg = await next.invoke('connect.status')
    assert.equal(cfg.api.hasKey, false)
    assert.equal(cfg.linked, false)
    assert.deepEqual(cfg.choices, {})
  } finally {
    next.close()
  }
})
test('late input failure rolls back files, records and folder changes and permits a clean retry', (t) => {
  const from = isolated(t)
  const to = isolated(t)
  const { id } = from.importPDF(sample, 'fixture.pdf')
  from.set('folders', [{ id: 'incoming', name: 'Transferred' }])
  from.save(id, 'note', 'a', { html: 'Transferred evidence' })
  const prior = to.importPDF(Buffer.concat([sample, Buffer.from('\n')]), 'existing.pdf')
  to.save(prior.id, 'note', 'primary', { html: 'My existing work' })
  to.set('folders', [{ id: 'existing', name: 'Before' }])
  const before = to.backup()
  const incoming = from.backup()
  const invalid = structuredClone(incoming)
  invalid.rows.records.push({ paper: id, kind: 'note', id: 'malformed', value: '{', updated: 1 })
  assert.throws(() => to.restore(invalid))
  assert.deepEqual(to.backup(), before)
  assert.equal(fs.existsSync(to.file(id)), false)
  assert.deepEqual(fs.readdirSync(to.dir), [prior.id + '.pdf'])
  assert.equal(to.restore(incoming), 1)
  assert.equal(to.records(prior.id).note[0].html, 'My existing work')
  assert.equal(to.records(id).note[0].html, 'Transferred evidence')
  to.save(id, 'note', 'a', { html: 'New local entry' })
  assert.equal(to.restore(incoming), 0)
  assert.equal(to.records(id).note[0].html, 'New local entry')
  assert.deepEqual(
    to.get('folders').map((row) => row.id),
    ['existing', 'incoming'],
  )
})
