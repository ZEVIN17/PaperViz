'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { DatabaseSync } = require('node:sqlite')
const { Store } = require('../desktop/store.cjs')
const { entries, revisions, commit } = require('../desktop/entries.cjs')
const ids = require('../desktop/record-id.cjs')
const old = 'a\0b'
function create(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-upgrade-'))
  const a = new Store(home)
  const paper = a.importPDF(Buffer.from('%PDF-A'), 'first.pdf').id
  const second = a.importPDF(Buffer.from('%PDF-B'), 'second.pdf').id
  const insert = a.db.prepare('INSERT INTO records VALUES(?,?,?,?,500)')
  const add = (kind, id, body, owner = paper) => insert.run(owner, kind, id, JSON.stringify(body))
  add('note', 'a', { id: 'a', html: 'first' })
  add('note', old, { id: old, html: 'untouched ' + old, stamp: 'two' })
  add('note', old, { id: old, html: 'other' }, second)
  const stores = [a]
  const open = () => {
    const b = new Store(home)
    stores.push(b)
    return b
  }
  t.after(() => {
    for (const store of stores) if (store.db.isOpen) store.close()
    fs.rmSync(home, { recursive: true, force: true })
  })
  return { home, a, open, add, paper, second }
}

test('old NUL keys are independently editable, preserving typed pointers and untouched prose', (t) => {
  const { a, open, paper, second, add, home } = create(t)
  add('revision', 'v1', { noteId: old, title: 'draft' })
  add('note', 'fork', { conflictOf: old, html: 'branch' })
  add('chat', old, { id: old, messages: [], threadId: 'source' })
  add('chat', 'c', { branch: { parent: old, through: 4 }, messages: [] })
  a.patch(paper, { metadata: { chat: old } })
  a.patch(second, { metadata: { noteOwner: paper, note: old } })
  a.close()
  const b = open()
  assert.equal(b.keyRepair.count, 3)
  const meta = b.item(second).metadata
  const read = (id) => entries(b.db, paper, 'note', id)
  assert.equal(read(meta.note).html, 'untouched ' + old)
  assert.notEqual(meta.note, entries(b.db, second, 'note')[0].id)
  assert.equal(read('fork').conflictOf, meta.note)
  assert.equal(revisions(b.db, paper, meta.note).at(0).title, 'draft')
  const chat = b.item(paper).metadata.chat
  assert.notEqual(chat, meta.note)
  assert.equal(entries(b.db, paper, 'chat', 'c').branch.parent, chat)
  assert.equal(entries(b.db, paper, 'chat', chat).threadId, 'source')
  commit(b, {
    paper,
    kind: 'note',
    id: meta.note,
    edit: { expected: 'two', recovery: 'copy' },
    value: { id: meta.note, stamp: 'three', html: 'edited' },
  })
  assert.equal(read('a').html, 'first')
  assert.equal(read(meta.note).html, 'edited')
  const file = path.join(home, b.keyRepair.name)
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o077, 0)
  const copy = new DatabaseSync(file, { readOnly: true })
  try {
    assert.equal(copy.prepare("SELECT count(*) n FROM records WHERE hex(id)='610062'").get().n, 3)
    assert.equal(copy.prepare("SELECT count(*) n FROM records WHERE value LIKE '%edited%'").get().n, 0)
  } finally {
    copy.close()
  }
  b.close()
  const c = open()
  assert.equal(c.keyRepair, undefined)
  assert.equal(fs.readdirSync(home).filter((f) => f.startsWith('before-key-repair')).length, 1)
})
test('a failed migration rolls all pointers back and keeps a readable recovery database', (t) => {
  const { a, open, home } = create(t)
  a.db.exec(
    "CREATE TRIGGER blocked BEFORE UPDATE OF id ON records BEGIN SELECT RAISE(ABORT,'write failed'); END",
  )
  a.close()
  assert.throws(open, /write failed/)
  for (const file of fs.readdirSync(home).filter((f) => f.endsWith('.sqlite'))) {
    const db = new DatabaseSync(path.join(home, file), { readOnly: true })
    try {
      assert.equal(db.prepare("SELECT count(*) n FROM records WHERE hex(id)='610062'").get().n, 2)
    } finally {
      db.close()
    }
  }
  assert.equal(fs.readdirSync(home).filter((f) => f.endsWith('.sqlite')).length, 2)
})
test('long keys, linked draft evidence and user input remain unambiguous in backup and IPC', (t) => {
  const { a, open, paper, add } = create(t)
  const long = '📝'.repeat(257)
  add('note', long, { html: 'long id' })
  add('note', '📖'.repeat(256), { html: 'valid at limit' })
  a.db.prepare('INSERT INTO drafts VALUES(?,?,?,0)').run(old, paper, 'draft')
  add('history', ids.evidence + old, { page: 4 })
  assert.throws(() => a.save(paper, 'note', old, { html: 'unsafe' }))
  assert.throws(() => a.save(paper, 'chat', '\ud800', null))
  a.close()
  const b = open()
  const backup = b.backup()
  assert.equal(b.keyRepair.count, 5)
  assert(backup.rows.records.every((r) => ids.record(r.kind, r.id)))
  assert(backup.rows.records.some((r) => r.id === '📖'.repeat(256)))
  const d = backup.rows.drafts[0]
  assert(ids(d.id))
  assert.equal(JSON.parse(backup.rows.records.find((r) => r.id === ids.evidence + d.id).value).page, 4)
})
test('a backup that cannot be flushed never starts the upgrade', (t) => {
  const { a, open, home } = create(t)
  a.close()
  const fail = t.mock.method(fs, 'fsyncSync', () => {
    throw Error('no space')
  })
  assert.throws(open, /migration backup/)
  fail.mock.restore()
  assert(!fs.readdirSync(home).some((f) => f.startsWith('before-key-repair')))
  const db = new DatabaseSync(path.join(home, 'library.sqlite'), { readOnly: true })
  try {
    assert.equal(db.prepare('SELECT count(*) n FROM records WHERE instr(id,char(0))>0').get().n, 2)
  } finally {
    db.close()
  }
})
