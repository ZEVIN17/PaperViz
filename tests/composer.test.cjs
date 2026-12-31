'use strict'
const test = require('node:test')
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path')
const { spawnSync } = require('node:child_process')
const assert = require('node:assert/strict')
const { Store } = require('../desktop/store.cjs')
const composer = require('../desktop/composer.cjs')
const { entries, commit, history } = require('../desktop/entries.cjs')
function fresh(t, home = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-draft-'))) {
  const store = new Store(home)
  t.after(() => {
    store.close()
    fs.rmSync(home, { recursive: true, force: true })
  })
  return store
}
function setup(t) {
  const store = fresh(t)
  const paper = store.importPDF(Buffer.from('%PDF-session'), 'research.pdf').id
  const other = store.importPDF(Buffer.from('%PDF-other'), 'notes.pdf').id
  const row = {
    title: 'Study',
    id: 'x',
    stamp: 'start',
    updatedAt: 1,
    messages: [{ role: 'user', content: 'initial' }],
    threadId: 'original',
  }
  for (const p of [paper, other]) store.save(p, 'chat', row.id, row)
  const update = (expected, stamp, part) =>
    composer.change(store, {
      paper,
      id: row.id,
      edit: { expected },
      value: { stamp, updatedAt: 2, ...part },
    })
  const read = () => entries(store.db, paper, 'chat', row.id)
  const write = (expected, value) =>
    commit(store, { paper, id: row.id, kind: 'chat', value, edit: { expected, recovery: 'safe' } })
  return { paper, other, row, store, update, read, write }
}
test('draft plus scroll position survive a killed writer and open in an ordinary chat record', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'crash-writer-'))
  const child = spawnSync(
    process.execPath,
    [
      '-e',
      `
    const store=new(require('./desktop/store.cjs').Store)(process.argv[1])
    const paper=store.importPDF(Buffer.from('%PDF-example'),'only.pdf').id
    store.save(paper,'chat','c',{id:'c',messages:[],stamp:'old'})
    for (const [expected,stamp,fields] of [['old','first',{draft:'实验设想 α'}],['first','final',{scrollTop:302}]])
      require('./desktop/composer.cjs').change(store,{paper,id:'c',edit:{expected},value:{stamp,updatedAt:2,...fields}})
    process.kill(process.pid,'SIGKILL')
    `,
      home,
    ],
    { cwd: path.resolve(__dirname, '..') },
  )
  assert(
    child.signal === 'SIGKILL' || (process.platform === 'win32' && child.status !== 0),
    String(child.stderr),
  )
  const store = fresh(t, home)
  const record = JSON.parse(store.db.prepare("SELECT value FROM records WHERE kind='chat'").get().value)
  assert.equal(record.draft, '实验设想 α')
  assert.equal(record.scrollTop, 302)
  assert.equal(record.stamp, 'final')
  assert.equal(store.db.prepare('SELECT count(*) AS n FROM records').get().n, 1)
})
test('history and backup see the pending draft but the reader and another paper cannot', (t) => {
  const { store, paper, other, update, read } = setup(t)
  for (let i = 1; i <= 25; i++)
    assert.equal(
      update(i === 1 ? 'start' : 's' + (i - 1), 's' + i, { draft: 'private ' + i }).conflict,
      false,
    )
  assert.equal(read().draft, 'private 25')
  assert.equal(entries(store.db, other, 'chat', 'x').draft, undefined)
  assert.equal(store.records(paper, true).history, undefined)
  assert.equal(store.records(paper).chat[0].draft, 'private 25')
  const search = (owner) =>
    history(store.db, { paper: owner, kind: 'chat', scope: 'library', includeHome: true, q: 'private 25' })
  const matches = search(paper)
  assert.deepEqual(matches.map((r) => r.owner), [paper])
  assert.match(matches[0].preview, /private 25/)
  assert.deepEqual(search(other), [])
  const backup = store.backup()
  assert(!backup.rows.records.some((r) => r.id.startsWith(composer.prefix)))
  const target = fresh(t)
  target.restore(backup)
  assert.equal(target.records(paper).chat[0].draft, 'private 25')
  assert.equal(target.records(paper).chat[0].threadId, 'original')
})
test('stale writers can only save separate copies and the next full turn folds the journal', (t) => {
  const { store, paper, row, read, update, write } = setup(t)
  update('start', 'new', { draft: 'mine' })
  assert.deepEqual(update('start', 'stale', { draft: 'theirs' }), { full: true })
  assert.deepEqual(write('start', { ...row, draft: 'theirs', stamp: 'stale' }), {
    conflict: true,
    id: 'safe',
  })
  assert.equal(read().draft, 'mine')
  assert.equal(entries(store.db, paper, 'chat', 'safe').threadId, undefined)
  assert.equal(entries(store.db, paper, 'chat', 'safe').draft, 'theirs')
  const next = {
    ...read(),
    stamp: 'sent',
    draft: '',
    messages: [...row.messages, { role: 'assistant', content: 'ok' }],
  }
  assert(!write('new', next).conflict)
  assert.equal(read().draft, '')
  assert.equal(read().messages.length, 2)
  assert(!store.db.prepare('SELECT 1 FROM records WHERE ' + composer.pending).get())
})
test('journal failure, unsupported fields and a failed full edit cannot clear committed input', (t) => {
  const { store, read, update, write } = setup(t)
  update('start', 'good', { draft: 'recover me' })
  assert.throws(() => update('good', 'bad', { messages: [], threadId: 'other' }), /Invalid/)
  store.db.exec("CREATE TRIGGER fail BEFORE INSERT ON records BEGIN SELECT RAISE(ABORT,'full'); END")
  assert.throws(() => update('good', 'bad', { draft: 'later' }), /full/)
  assert.throws(() => write('good', { ...read(), stamp: 'bad', draft: '' }), /full/)
  assert.throws(() => store.backup(), /full/)
  assert.equal(read().draft, 'recover me')
  assert.equal(read().stamp, 'good')
})
test('a replaced base after an unclean exit cannot inherit an unrelated draft', (t) => {
  const { store, paper, update, read } = setup(t)
  update('start', 'typing', { draft: 'old body' })
  store.save(paper, 'chat', 'x', { stamp: 'imported', messages: [], draft: 'replacement', archived: true })
  composer.compact(store)
  assert.equal(read().draft, 'replacement')
  const copy = entries(store.db, paper, 'chat').find((r) => r.conflictOf === 'x')
  assert.equal(copy.draft, 'old body')
  assert.equal(copy.archived, true)
  assert.deepEqual(copy.messages, [])
})
test('only complete same-source, untruncated pairs can appear in future chat context', async () => {
  const { historyFor, referencePages } = await import('../src/chat-context.js')
  const pair = (i, kw = {}) => [
    { role: 'user', content: 'q' + i },
    { role: 'assistant', content: 'a' + i, ...kw },
  ]
  const messages = [
    ...Array.from({ length: 18 }, (_, i) => pair(i)).flat(),
    ...pair('other', { compare: { paper: 'B' } }),
    ...pair('partial', { partial: true }),
  ]
  const a = historyFor({ messages }, 0)
  assert.equal(a.length, 24)
  assert.equal(a[0].content, 'q6')
  assert.equal(a.at(-1).content, 'a17')
  assert.deepEqual(historyFor({ messages }, 36), [])
  assert.deepEqual(
    referencePages({ role: 'assistant', content: '[p. 2] [p. 4] [p. 3]', sourcePages: [1, 2, 3] }, 5),
    [2, 3],
  )
  assert.deepEqual(referencePages({ role: 'assistant', content: 'no source', scope: 'whole' }, 5), [])
})

test('adoption labels context and flags out-of-scope pages without conflating equal page numbers', async () => {
  const { noteTurn, referencePages } = await import('../src/chat-context.js')
  const { quoteHTML } = await import('../src/note-quote.js')
  const m = {
    role: 'assistant',
    scope: 'related',
    content: '[p. 6] [p. 3] [p. 3]',
    page: 3,
    sourcePages: [1, 3],
  }
  const id = 'a'.repeat(64),
    other = 'b'.repeat(64)
  const html = (values) =>
    quoteHTML(
      id,
      noteTurn({ ...m, ...values }, 7, (z) => z),
      (s) => s,
      (owner, s) => owner + '/' + s.page + '/' + s.source,
    )
  assert.match(html({}), /请核对原文<br>回答引用 · <a/)
  assert.doesNotMatch(html({}), /data-page="[16]"/)
  assert.deepEqual(referencePages({ ...m, content: '[p. 8]' }, 7), [])
  assert.match(html({ content: 'ok' }), /提问材料 · <a/)
  assert.doesNotMatch(html({ scope: 'whole', content: 'none', sourcePages: undefined }), /<a|提问材料/)
  assert.match(
    html({ scope: 'whole', content: '[p. 7]', sourcePages: undefined }),
    /回答引用 .*data-page="7"/,
  )
  assert.doesNotMatch(html({ scope: 'related', sourcePages: undefined }), /<a/)
  const pair = html({
    scope: 'compare',
    sourcePages: [3],
    compare: { paper: other, page: 3 },
    content: '[A p. 3] vs [B p. 3]',
  })
  assert(pair.includes(id + '/3/">A p. 3') && pair.includes(other + '/3/">B p. 3'))
  // A stale selection must not attach its text to a related-page question.
  const related = html({ role: 'user', evidence: { text: 'quoted' } })
  assert.doesNotMatch(related, /quoted/)
  const user = html({ role: 'user', scope: 'selection', evidence: { page: 3, text: 'quoted' } })
  assert(user.includes(id + '/3/quoted') && !user.includes(id + '/1/quoted'))
})

test('text coverage distinguishes unloaded, blank and explicitly included pages before submission', async () => {
  const { textScope, citationInfo, noteTurn } = await import('../src/chat-context.js')
  const sparse = Array(5)
  sparse[1] = { body: '\n' }
  sparse[3] = { body: 'Findings' }
  sparse[4] = { body: 'Limitations' }
  const waiting = textScope(sparse, 'readable', null)
  assert.deepEqual(waiting.pending, [1, 3])
  assert.deepEqual(waiting.missing, [2])
  assert.equal(waiting.material, '')
  sparse[0] = { body: 'Introduction' }
  sparse[2] = { body: '   ' }
  const ready = textScope(sparse, 'readable', null)
  assert.equal(textScope(sparse, 'whole', null).material, '')
  assert.equal(textScope(sparse, 'page', 2).material, '')
  assert.equal(ready.material, '[p. 1] Introduction\n[p. 4] Findings\n[p. 5] Limitations')
  const m = {
    scope: 'readable',
    sourcePages: ready.included,
    role: 'assistant',
    content: '[p. 2] [p. 4] [p. 9]',
  }
  const info = citationInfo(m, 5)
  assert.deepEqual([...info.cites], [4])
  assert.deepEqual([...info.outside], [2, 9])
  const copy = noteTurn({ ...m, content: 'No citations.' }, 5, (z) => z)
  assert.equal(copy.coverage, '仅含文字页 · 3/5')
  assert.deepEqual(copy.sourcePages, [])
})

test('page-specific draft location follows the compact edit through scroll, settlement and reassignment', (t) => {
  const { paper, store, row, update, read } = setup(t)
  const { revisit } = require('../desktop/revisit.cjs')
  const recap = () => revisit(store.db, { paper }).chat[0]
  store.save(paper, 'chat', row.id, {
    ...row,
    scope: 'page',
    draft: 'without page information',
    messages: [
      { role: 'user', page: 3, scope: 'page', content: 'First question' },
      { role: 'assistant', content: 'Complete' },
    ],
  })
  assert.equal(recap().priorOnly, true)
  assert.throws(() => update('start', 'bad', { draft: 'page', draftPage: -4 }), /Invalid composer/)
  assert.throws(() => update('start', 'bad', { draftPage: 2 }), /Invalid composer/)
  update('start', 'saved', { draft: 'Which group?', draftPage: 5 })
  update('saved', 'scroll', { scrollTop: 303 })
  assert.equal(recap().page, 5)
  assert.equal(recap().draftAt, true)
  assert.equal(read().draftPage, 5)
  composer.compact(store)
  assert.equal(read().draftPage, 5)
  assert.equal(read().draft, 'Which group?')
  assert.equal(read().messages[0].page, 3)
  update('scroll', 'decided', { draft: 'Which group?', draftPage: 4 })
  assert.equal(recap().page, 4)
  update('decided', 'clear', { draft: '', draftPage: null })
  assert.equal(read().draftPage, null)
  assert.equal(recap().page, 3)
  assert.equal(recap().draftAt, undefined)
})
