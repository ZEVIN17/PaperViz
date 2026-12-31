'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { Store } = require('../desktop/store.cjs')
const { service, query } = require('../desktop/passages.cjs')
const { findNotes } = require('../desktop/desk-notes.cjs')

test('Only the latest pending search runs, clear bypasses slow work and closing cancels the draft', async (t) => {
  const { createSearchQueue } = await import('../src/search-queue.js')
  const queue = createSearchQueue()
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const sent = []
  let release
  const first = new Promise((resolve) => (release = resolve))
  const type = (q, promise) => {
    queue.schedule(q, () => {
      sent.push(q)
      return promise
    })
    t.mock.timers.tick(110)
  }
  type('slow', first)
  type('while')
  type('typing')
  assert.deepEqual(sent, ['slow'])
  type('')
  type('最新')
  assert.deepEqual(sent, ['slow', ''])
  release()
  await first
  assert.deepEqual(sent, ['slow', '', '最新'])
  queue.schedule('late', () => sent.push('late'))
  queue.cancel()
  t.mock.timers.tick(110)
  assert.deepEqual(sent, ['slow', '', '最新'])
})

test('Find retains raw Unicode offsets across dense pages, case folds and variable whitespace', async () => {
  const { paperMatcher } = await import('../src/paper-find.js')
  const pages = [
    { num: 1, body: 'İ🌿' + '(⾃)K+. '.repeat(121) + '(自)K+.\n\t𐐀' },
    { num: 2, body: '(自)k+.\n𐐨' },
  ]
  function run(term) {
    const iterator = paperMatcher(term)(pages)
    let row = iterator.next()
    while (!row.done) row = iterator.next()
    return row.value
  }
  for (const term of ['(自)k+.', '(⾃)K+.']) {
    const { groups, total } = run(term)
    assert.equal(total, 123)
    const points = groups.get(1).positions
    assert.deepEqual([...points.slice(0, 2)], [3, 9])
    assert.deepEqual([...points.slice(-2)], [850, 856])
    assert.equal(groups.get(2).first, 122)
    assert.deepEqual([...groups.get(2).positions], [0, 6])
  }
  for (const term of ['𐐨', '(⾃)K+. 𐐨']) {
    const { groups, total } = run(term)
    assert.equal(total, 2)
    for (const { page, positions } of groups.values())
      assert.equal(page.body.slice(...positions).endsWith(page.num === 1 ? '𐐀' : '𐐨'), true)
  }
})

test('Single-letter hits retain all Unicode equivalents, both cases and ascending raw offsets', async () => {
  const { paperMatcher } = await import('../src/paper-find.js')
  const letters = 'abcdefghijklmnopqrstuvwxyz'
  const body = (letters + 'K𐐀ſİ' + letters.toUpperCase()).repeat(100)
  for (const q of letters + letters.toUpperCase()) {
    const stream = paperMatcher(q)([{ num: 1, body }])
    let step = stream.next()
    while (!step.done) step = stream.next()
    assert.deepEqual(
      [...step.value.groups.get(1).positions],
      [...body.matchAll(new RegExp(q, 'giu'))].flatMap((m) => [m.index, m.index + m[0].length]),
    )
  }
})

function profile(t) {
  const root = mkdtempSync(join(tmpdir(), 'pv-search-snapshot-'))
  const store = new Store(root)
  const id = store.importPDF(Buffer.from('%PDF-test'), 'Fixture.pdf').id
  const worker = service(root)
  t.after(async () => {
    await worker.close()
    store.close()
    rmSync(root, { recursive: true, force: true })
  })
  const save = store.db.prepare(
    "INSERT OR REPLACE INTO records(rowid,paper,kind,id,value,updated) VALUES(?,?,'note',?,?,1)",
  )
  return {
    id,
    store,
    worker,
    write: (row, value) => save.run(row, id, 'n' + row, JSON.stringify(value)),
  }
}

test('Desk cache is library-local and invalidated by edits with the same rowid and timestamp', async (t) => {
  const { id, store, worker, write } = profile(t)
  const other = profile(t)
  write(1, {
    html: '<img alt="private" src="' + 'a'.repeat(8192) + '"><p>甲<b>乙</b>🌿</p>',
    title: 'Übersetzen',
  })
  other.write(1, { html: 'Other profile' })
  const check = async (q, extra = {}) => {
    const request = { q, ...extra }
    const notes = await worker.search({ ...request, mode: 'deskNotes' })
    assert.deepEqual(notes, findNotes(store.db, request))
    const papers = { mode: 'papers', q }
    assert.deepEqual(await worker.search(papers), query(store.db, papers, false))
    return notes
  }
  const [entry] = (await check('甲乙')).items
  assert.equal(entry.owner, id)
  assert.equal((await check('ÜBERSETZEN')).count, 1)
  assert.equal((await check('private')).count, 0)
  assert.deepEqual(await other.worker.search({ mode: 'papers', q: '甲乙' }), [])
  assert.deepEqual(await other.worker.search({ mode: 'papers', q: 'Other profile' }), [other.id])
  write(1, { html: '甲乙 amended' })
  assert.equal(await check('甲乙', { entry }), null)
  assert.equal((await check('amended')).count, 1)
  write(1, { html: '甲乙', archived: true })
  assert.equal((await check('甲乙')).count, 0)
  write(1, { html: '甲乙', deletedAt: 1 })
  assert.equal((await check('甲乙')).count, 0)
  store.db.exec('DELETE FROM records')
  write(1, { html: 'Restored', topic: 'Second topic' })
  assert.equal((await check('second topic')).count, 1)
  store.patch(id, { metadata: { folder: 'f' } })
  assert.equal((await check('Restored', { loose: true })).count, 0)
  assert.equal((await check('restored', { folder: 'f' })).count, 1)
})

test('Uncached notes beyond the text budget still count and retain the full version', async (t) => {
  const { id, worker, write } = profile(t)
  write(1, { html: 'a'.repeat(4 * 1024 * 1024) + ' needle' })
  write(2, { html: 'Small needle' })
  const request = { mode: 'deskNotes', q: 'needle' }
  const result = await worker.search(request)
  assert.equal(result.count, 2)
  assert.deepEqual(await worker.search({ mode: 'papers', q: 'needle' }), [id])
  assert.deepEqual(await worker.search(request), result)
  const entry = result.items.find((row) => row.id === 'n1')
  assert.equal((await worker.search({ ...request, entry })).id, 'n1')
})
