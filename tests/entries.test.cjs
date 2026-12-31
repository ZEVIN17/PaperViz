const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path')
const { Store } = require('../desktop/store.cjs')
const { entries, revisions, commit } = require('../desktop/entries.cjs')
function isolated(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-entries-'))
  const store = new Store(dir)
  const [paper, other] = ['left', 'right'].map((x) => store.importPDF(Buffer.from('%PDF-' + x), x).id)
  t.after(() => {
    store.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  function write(expected, stamp, html, extra = {}, opts = {}) {
    return commit(store, {
      paper,
      kind: 'note',
      id: 'a',
      value: { id: 'a', stamp, html, ...extra },
      edit: { expected, recovery: 'fork', ...opts },
    })
  }
  return { store, db: store.db, paper, other, write }
}
test('reader avoids copying private histories while imported owner and id cannot redirect an edit', (t) => {
  const { store, db, paper, other } = isolated(t)
  store.save(paper, 'note', 'a', { id: 'b', owner: other, html: 'first' })
  store.save(paper, 'chat', 'a', { messages: [] })
  store.save(paper, 'marks', 'all', { items: [1] })
  store.save(paper, 'revision', 'r', { noteId: 'a', html: 'older' })
  assert.equal(entries(db, paper, 'note', 'a').owner, paper)
  assert.equal(entries(db, paper, 'note', 'a').id, 'a')
  assert.equal(entries(db, other, 'note', 'a'), null)
  assert.deepEqual(store.records(paper, true), { marks: [{ items: [1], id: 'all' }], drafts: [] })
  assert.equal(store.records(paper).note[0].id, 'a')
  assert.throws(() => entries(db, paper, 'marks'))
})
test('stale rapid edits recover to one separate copy without changing a newer saved note', (t) => {
  const { db, paper, write } = isolated(t)
  write(null, '1', 'base')
  write('1', '2', 'newer')
  assert.deepEqual(write('1', '3', 'my stale draft', { deletedAt: 123 }), { id: 'fork', conflict: true })
  write('3', '4', 'my final draft')
  assert.equal(entries(db, paper, 'note', 'a').html, 'newer')
  assert.equal(entries(db, paper, 'note', 'fork').html, 'my final draft')
  assert.equal(entries(db, paper, 'note').length, 2)
  assert.throws(() => write('1', '5', 'bad late save'))
})
test('note versions and restoration snapshots commit together, including a simulated full disk', (t) => {
  const { store, db, paper, write } = isolated(t)
  write(null, 'one', '甲')
  write('one', 'two', '乙')
  write('two', 'three', '丙')
  write('three', 'four', '甲', {}, { snapshot: true })
  assert.deepEqual(
    revisions(db, paper, 'a').map((r) => r.html),
    ['丙', '甲'],
  )
  db.exec(
    "CREATE TRIGGER full BEFORE INSERT ON records WHEN new.kind='note' BEGIN SELECT RAISE(ABORT,'disk full'); END",
  )
  assert.throws(() => write('four', 'five', '戊', {}, { snapshot: true }), /disk full/)
  assert.equal(revisions(db, paper, 'a').length, 2)
  assert.equal(store.records(paper).note[0].html, '甲')
})
test('trash remains recoverable through backup without leaking removed content in library results', (t) => {
  const { store, paper, write } = isolated(t)
  write(null, '1', 'rarelyUsed')
  assert.equal(store.list('rarelyUsed').papers.length, 1)
  write('1', '2', 'rarelyUsed', { deletedAt: Date.now() })
  assert.equal(store.list('rarelyUsed').papers.length, 0)
  const target = isolated(t).store
  target.db.exec('DELETE FROM papers')
  target.restore(store.backup())
  assert.equal(entries(target.db, paper, 'note', 'a').html, 'rarelyUsed')
  write('2', '3', 'rarelyUsed', { deletedAt: null })
  assert.equal(store.list('rarelyUsed').papers.length, 1)
})
test('history searches conversation bodies in a worker and returns the correct owner, no thread or image', async (t) => {
  const { store, paper, other } = isolated(t)
  const { service } = require('../desktop/passages.cjs')
  const svc = service(store.root)
  // Close the worker's SQLite handle before the fixture removes the directory on Windows.
  try {
    for (const id of [paper, other]) {
      store.patch(id, { metadata: { folder: 'r' } })
      store.save(id, 'chat', '1', {
        threadId: 'private-thread',
        selection: { image: 'private-image' },
        messages: [{ role: 'user', content: 'δ accuracy' }],
      })
    }
    const query = () =>
      svc.search({ mode: 'history', paper, kind: 'chat', q: 'Accuracy', scope: 'project' })
    const rows = await query()
    assert.equal(rows.length, 1)
    assert.equal(rows[0].owner, other)
    assert.doesNotMatch(JSON.stringify(rows), /private-/)
    store.patch(other, { deleted: 1 })
    assert.deepEqual(await query(), [])
  } finally {
    await svc.close()
  }
})
test('starting with a title still snapshots the first actual sentence, and deliberate overwrites bypass the clock', (t) => {
  const { db, paper, write } = isolated(t)
  write(null, '1', '', { title: 'O' })
  write('1', '2', '', { title: 'Observation' })
  write('2', '3', 'first', { title: 'Observation' })
  write('3', '4', 'first sentence', { title: 'Observation' })
  write('4', '5', 'first sentence.', { title: 'Observation' })
  write('5', '6', 'replacement', { title: 'Observation' }, { snapshot: true })
  assert.deepEqual(
    revisions(db, paper, 'a').map((r) => r.html),
    ['first sentence.', 'first'],
  )
})

test('unfinished conversations surface without returning another paper’s draft or hiding earlier search hits', (t) => {
  const { store, db, paper, other } = isolated(t)
  const { history } = require('../desktop/entries.cjs')
  const { latestPreview, resumeKind } = require('../desktop/entry-text.cjs')
  const question = { role: 'user', content: 'Compare effects in Figure 2' }
  const answer = { role: 'assistant', content: 'An effect may depend on the sample.' }
  const ms = [question, answer, { ...question, content: 'Check the second condition' }, answer]
  const row = { title: question.content, messages: ms, draft: 'hidden next step' }
  store.save(other, 'chat', 'x', row)
  store.save(other, 'chat', 'y', { messages: [], draft: 'not yet sent' })
  store.save(other, 'chat', 'z', { messages: [question, { ...answer, partial: true }] })
  store.save(other, 'chat', 'k', { messages: [question, answer] })
  const list = (q = '') => history(db, { kind: 'chat', paper, scope: 'library', q })
  const found = Object.fromEntries(list().map((r) => [r.id, r]))
  assert.equal(found.x.resume, 'draft')
  assert.equal(found.y.resume, 'unsent')
  assert.equal(found.y.preview, '')
  assert.equal(found.z.resume, 'incomplete')
  assert.equal(found.k.resume, '')
  assert.equal(found.x.preview, ms[2].content)
  assert.equal(found.k.preview, answer.content)
  assert.doesNotMatch(JSON.stringify(found), /hidden next step|not yet sent/)
  assert.deepEqual(list('hidden next step'), [])
  assert(
    list('sample')
      .find((r) => r.id === 'x')
      .preview.includes('sample'),
  )
  assert.equal(latestPreview(row, true), row.draft)
  assert.equal(resumeKind({ messages: ms, draft: '  ' }), '')
  assert.equal(resumeKind({ messages: [question] }), 'incomplete')
})

test('a paper recap prioritizes unfinished local work without exposing private drafts or model payloads', (t) => {
  const { db, paper, other, store } = isolated(t)
  const { revisit } = require('../desktop/revisit.cjs')
  const messages = [
    {
      role: 'user',
      content: 'Which cohorts?',
      scope: 'page',
      page: 3,
      evidence: { image: 'hidden-pixels' },
    },
    { role: 'assistant', content: 'hidden-answer' },
  ]
  for (const [id, data] of Object.entries({
    late: { updatedAt: 8000 },
    early: { updatedAt: 1000, stamp: 'alpha' },
    pending: { updatedAt: 2000, messages: [...messages.slice(0, 1)] },
    trash: { deletedAt: 5, draft: 'hidden-draft' },
    archived: { archived: true, draft: 'hidden-draft' },
    empty: { messages: [] },
  }))
    store.save(paper, 'chat', id, { threadId: 'hidden-thread', messages, ...data })
  store.save(other, 'chat', 'pending', { draft: 'hidden-other', messages: [] })
  require('../desktop/composer.cjs').change(store, {
    paper,
    id: 'early',
    edit: { expected: 'alpha' },
    value: { draft: 'hidden-composer', stamp: 'beta', updatedAt: 2200 },
  })
  const recap = revisit(db, { paper })
  assert.deepEqual(
    recap.chat.map((x) => [x.id, x.resume, x.page]),
    [
      ['early', 'draft', 3],
      ['pending', 'incomplete', 3],
    ],
  )
  assert.equal(recap.chat[0].excerpt, 'Which cohorts?')
  assert(!JSON.stringify(recap).includes('hidden'))
  assert.equal(revisit(db, { paper, entry: { ...recap.chat[1], owner: other } }), null)
  store.save(paper, 'chat', 'pending', { archived: true, messages })
  assert.equal(revisit(db, { paper, entry: recap.chat[1] }), null)
  store.save(paper, 'chat', 'early', { messages: [], draft: 'hidden-unsent' })
  const edited = revisit(db, { paper })
  assert.equal(edited.chat[0].resume, 'unsent')
  assert.equal(edited.chat[0].excerpt, '')
  assert.equal(edited.chat[1].id, 'late')
})

test('recap can reopen only an active linked note and keeps its owner even when local ids collide', (t) => {
  const { db, paper, other, store } = isolated(t)
  const { revisit } = require('../desktop/revisit.cjs')
  store.patch(paper, { metadata: { noteOwner: other, note: 'same' } })
  store.save(other, 'note', 'same', { linkedPapers: [paper], html: '<p>Shared &amp; edited</p>' })
  store.save(paper, 'note', 'same', { html: '<p>Local</p>' })
  store.save(paper, 'note', 'old', { html: '<p>Old</p>', archived: true })
  const recap = revisit(db, { paper })
  assert.deepEqual(
    recap.note.map((x) => [x.owner, x.excerpt]),
    [
      [other, 'Shared & edited'],
      [paper, 'Local'],
    ],
  )
  assert.deepEqual(revisit(db, { paper, entry: recap.note[0] }), recap.note[0])
  store.save(other, 'note', 'same', { html: 'No longer linked' })
  assert.equal(revisit(db, { paper, entry: recap.note[0] }), null)
  assert.equal(revisit(db, { paper }).note[0].owner, paper)
  store.patch(paper, { deleted: 1 })
  assert.equal(revisit(db, { paper }), null)
})
