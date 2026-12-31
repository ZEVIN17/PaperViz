'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { Store } = require('../desktop/store.cjs')
const { entries, revisions } = require('../desktop/entries.cjs')
const { review } = require('../desktop/purge-links.cjs')
function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-keep-'))
  const s = new Store(dir)
  t.after(() => {
    s.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  const [a, b, c, d] = ['Review', 'Research', 'Appendix', 'Other'].map(
    (n) => s.importPDF(Buffer.from('%PDF-' + n), n).id,
  )
  const note = {
    id: 'same',
    stamp: 'old',
    linkedPapers: [c, b, b, d],
    html: 'Thought <img alt="image">',
    title: 'Shared',
    topic: 'review',
    favorite: true,
    archived: true,
    createdAt: 7,
    updatedAt: 9,
  }
  s.save(a, 'note', 'same', note)
  s.save(a, 'revision', 'r', { noteId: 'same', time: 8, html: 'original' })
  s.save(a, 'note', 'own', { html: 'unlinked' })
  s.save(a, 'revision', 'skip', { noteId: 'own', html: 'private' })
  s.save(b, 'note', 'same', { id: 'same', html: 'different note' })
  s.save(b, 'revision', 'r', { noteId: 'same', time: 2, html: 'unrelated' })
  for (const p of [b, c, d]) s.patch(p, { metadata: { noteOwner: a, note: 'same', page: 9 } })
  s.organize([a, c], 'trash')
  const decision = (ids = [a], action = 'move') => ({ token: review(s.db, ids).token, action })
  return { s, a, b, c, d, decision, note }
}
test('Shared notes require explicit, current choices. A renderer cannot substitute the destination', (t) => {
  const { s, a, b, c, d, decision, note } = setup(t)
  const plan = review(s.db, [a])
  assert.equal(plan.count, 1)
  assert.equal(plan.items[0].to, b)
  assert(!JSON.stringify(plan).includes('Thought'))
  assert.throws(() => s.purge(a), /changed/)
  assert.throws(() => s.purge(a, { ...decision(), action: 'rename' }), /changed/)
  const prior = decision()
  s.save(a, 'note', 'same', { ...note, html: 'changed without changing stamp' })
  assert.throws(() => s.purge(a, prior), /changed/)
  const recent = decision()
  s.patch(b, { title: 'New name' })
  assert.throws(() => s.purge(a, recent), /changed/)
  const current = decision()
  s.organize([c], 'restore')
  assert.throws(() => s.purge(a, current), /changed/)
  const live = decision()
  assert.deepEqual(s.purge(a, { ...live, to: d }).destinations, [c])
  assert(s.item(d))
})
test('A collision remaps note and revision, the linked reader resumes the correct thought and keeps its position', (t) => {
  const { s, a, b, c, d, decision } = setup(t)
  const before = s.item(d)
  const choice = decision([a, c])
  const receipt = s.purge([c, a], choice)
  assert.deepEqual(receipt, { deleted: 2, deferred: 0, moved: 1, destinations: [b] })
  const dest = s.item(d)
  assert.equal(dest.updated, before.updated)
  assert.equal(dest.metadata.noteOwner, b)
  assert.equal(dest.metadata.page, 9)
  const key = dest.metadata.note
  assert.notEqual(key, 'same')
  assert.equal(s.item(b).metadata.note, key)
  assert.equal(entries(s.db, b, 'note', 'same').html, 'different note')
  const moved = entries(s.db, b, 'note', key)
  assert(moved.archived && moved.favorite)
  assert.equal(moved.createdAt, 7)
  assert.equal(moved.updatedAt, 9)
  assert.equal(moved.topic, 'review')
  assert.equal(moved.owner, b)
  assert.deepEqual(moved.linkedPapers, [d])
  assert.notEqual(moved.stamp, 'old')
  assert.equal(revisions(s.db, b, key)[0].html, 'original')
  assert.equal(revisions(s.db, b, 'same')[0].html, 'unrelated')
  assert.equal(s.records(b).revision.length, 2)
  assert(!s.item(a) && !s.item(c))
  assert.equal(s.records(d).note, undefined)
})
test('Moving and deleting are one operation even if the second file is busy', (t) => {
  const { s, a, b, c, d, decision } = setup(t)
  const initial = s.backup()
  const original = fs.rmSync
  const busy = t.mock.method(fs, 'rmSync', (f, ...args) => {
    if (f === s.file(c)) throw Error('busy')
    return original(f, ...args)
  })
  try {
    assert.throws(() => s.purge([a, c], decision([a, c])), /busy/)
  } finally {
    busy.mock.restore()
  }
  assert.deepEqual(s.backup(), initial)
  assert.equal(s.item(d).metadata.noteOwner, a)
  assert.equal(entries(s.db, b, 'note').length, 1)
})
test('Deliberate discard clears old pointers without deleting an unrelated same-key note', (t) => {
  const { s, a, b, d, decision } = setup(t)
  assert.equal(s.purge(a, decision([a], 'delete')).moved, 0)
  assert.equal(s.item(d).metadata.noteOwner, undefined)
  assert.equal(s.item(b).metadata.note, undefined)
  assert.equal(entries(s.db, b, 'note', 'same').html, 'different note')
})
test('A second owner also in Trash can be restored later. Deleted notes stay deleted', (t) => {
  const { s, a, b, c, d, note, decision } = setup(t)
  s.save(a, 'note', 'same', { ...note, deletedAt: 16, linkedPapers: [c] })
  const preview = review(s.db, [a])
  assert(preview.items[0].trashed && preview.items[0].deleted)
  s.purge(a, decision())
  assert.equal(s.item(d).metadata.noteOwner, undefined)
  assert.equal(s.item(b).metadata.noteOwner, undefined)
  assert(s.item(c).deleted)
  s.organize([c], 'restore')
  assert.equal(entries(s.db, c, 'note', 'same').deletedAt, 16)
})
test('Two old owners can converge on one existing paper without replacing each other', (t) => {
  const { s, a, b, c, note, decision } = setup(t)
  s.save(c, 'note', 'same', { ...note, html: 'from appendix', linkedPapers: [a, b] })
  s.save(c, 'revision', 'r', { noteId: 'same', html: 'older appendix' })
  const batch = [a, c]
  assert.equal(s.purge(batch, decision(batch)).moved, 2)
  const notes = entries(s.db, b, 'note')
  assert.equal(new Set(notes.map((n) => n.id)).size, 3)
  const appendix = notes.find((n) => n.html === 'from appendix')
  assert.equal(revisions(s.db, b, appendix.id)[0].html, 'older appendix')
  assert.deepEqual(appendix.linkedPapers, [])
})
