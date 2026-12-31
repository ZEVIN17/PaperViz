'use strict'
const { Store } = require('../desktop/store.cjs')
const { entries, history, opening } = require('../desktop/entries.cjs')
const composer = require('../desktop/composer.cjs')
const { recoverChats } = require('../src/chat-recovery.js')
const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path'),
  fs = require('node:fs'),
  os = require('node:os')
function create(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-summaries-'))
  const store = new Store(home)
  t.after(() => {
    store.close()
    fs.rmSync(home, { recursive: true, force: true })
  })
  const [paper, other] = ['a', 'b'].map((v) => store.importPDF(Buffer.from('%PDF-' + v), v).id)
  const chat = (i) => ({
    stamp: 's' + i,
    threadId: 'thread-' + i,
    messages: [
      { role: 'user', content: 'Query ' + i, evidence: { image: 'private image' } },
      { role: 'assistant', content: 'Claim ' + i },
    ],
    title: 'Chat ' + i,
  })
  store.tx(() => {
    for (let i = 0; i < 49; i++) {
      const status =
        i === 45 ? { pinned: true } : i === 47 ? { archived: true } : i === 48 ? { deletedAt: 14 } : {}
      store.save(paper, 'chat', String(i), { ...chat(i), ...status })
      store.save(paper, 'note', String(i), {
        html: '<p>Local note ' + i + '</p>',
        topic: 'p' + i,
        ...status,
      })
    }
    store.save(other, 'chat', '17', { ...chat(17), draft: 'Private manuscript' })
    store.save(other, 'note', '17', { html: 'Linked', linkedPapers: [paper] })
    store.save(other, 'note', '1', { html: 'Unlinked' })
  })
  return { store, paper, other, db: store.db }
}
test('a remembered older session wins and hides live inputs from other papers', (t) => {
  const { store, db, paper, other } = create(t)
  composer.change(store, {
    paper,
    id: '17',
    edit: { expected: 's17' },
    value: { draft: 'My next line', stamp: 'next', updatedAt: 123 },
  })
  const view = opening(db, paper, 'chat', '17')
  assert(view.partial)
  assert.deepEqual(
    view.entries.map((r) => r.id),
    ['17', '46', '45'],
  )
  assert.equal(view.entries[0].draft, 'My next line')
  assert.equal(view.entries[0].threadId, 'thread-17')
  const list = (scope) => history(db, { kind: 'chat', paper, scope, includeHome: true })
  const all = list('paper')
  assert.equal(all.length, 49)
  assert(all.every((r) => r.owner === paper))
  assert(all.find((r) => r.id === '45').pinned)
  assert.equal(all.find((r) => r.id === '48').deletedAt, 14)
  assert.equal(list('project').length, 49)
  const cross = list('library')
  assert.equal(cross.length, 50)
  assert.doesNotMatch(JSON.stringify(cross), /private image|thread-|Private manuscript/)
  assert.equal(cross.filter((r) => r.owner === other)[0].id, '17')
  assert.equal(
    history(db, { kind: 'chat', scope: 'paper', q: 'next line', paper, includeHome: true })[0].id,
    '17',
  )
})
test('a linked note keeps its original owner even when a local id is the same', (t) => {
  const { db, paper, other } = create(t)
  assert.equal(opening(db, paper, 'note', '48').entries[0].id, '46')
  const items = history(db, { paper, kind: 'note', scope: 'paper', includeHome: true })
  assert.equal(items.length, 50)
  const links = items.filter((v) => v.id === '17')
  assert.equal(links.length, 2)
  assert.equal(links.find((r) => r.linked).owner, other)
  assert.equal(entries(db, paper, 'note', '17').topic, 'p17')
  assert.equal(entries(db, other, 'note', '17').html, 'Linked')
  assert(!JSON.stringify(items).includes('<p>'))
})
test('a damaged archived or trashed conversation cannot be revived by partial recovery', (t) => {
  const { store, db, paper } = create(t)
  for (const [id, state] of [
    ['arc', { archived: true }],
    ['deleted', { deletedAt: 359 }],
  ]) {
    const damaged = {
      ...state,
      threadId: 'external',
      messages: [{}, { role: 'user', content: 'Read again' }],
    }
    store.save(paper, 'chat', id, damaged)
    assert(!opening(db, paper, 'chat', id).entries.some((x) => x.id === id))
    const row = entries(db, paper, 'chat', id)
    const recovered = recoverChats([row], () => id + '-copy').entries[0]
    assert.equal(recovered.archived, !!state.archived)
    assert.equal(recovered.deletedAt, state.deletedAt || null)
    assert.equal(recovered.threadId, undefined)
    assert.equal(recovered.recoveredFrom, id)
    assert.equal(recovered.owner, paper)
  }
})
test('a recovery reference cannot suppress a healthy namesake or a different paper', (t) => {
  const { store, db, paper, other } = create(t)
  const backup = { messages: [], recoveredFrom: '17', archived: true }
  store.save(paper, 'chat', 'copy', backup)
  store.save(other, 'chat', '17', { messages: [null, { role: 'user', content: 'Question' }] })
  const chats = history(db, { kind: 'chat', scope: 'library', paper, includeHome: true })
  assert.equal(chats.filter((c) => c.id === '17').length, 2)
  assert.equal(opening(db, paper, 'chat', '17').entries[0].id, '17')
  store.save(paper, 'chat', '17', { messages: [null, { role: 'user', content: 'Another' }] })
  const after = history(db, { kind: 'chat', scope: 'library', paper, includeHome: true })
  assert.deepEqual(
    after.filter((r) => r.id === '17').map((r) => r.owner),
    [other],
  )
  assert.equal(
    opening(db, paper, 'chat', '17', () => 'worker'),
    'worker',
  )
})
