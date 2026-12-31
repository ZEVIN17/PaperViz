'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { DatabaseSync } = require('node:sqlite')
const { history, opening } = require('../desktop/entries.cjs')
const { cleanText } = require('../desktop/entry-text.cjs')
const { revisit } = require('../desktop/revisit.cjs')
const { savedPage } = require('../desktop/saved-entries.cjs')
const { normalize } = require('../desktop/lexicon.cjs')

const paper = 'a'.repeat(64)
const other = 'b'.repeat(64)
function library(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec(`CREATE TABLE papers(id TEXT PRIMARY KEY,title TEXT,metadata TEXT,deleted INTEGER);
  CREATE TABLE records(paper TEXT, kind TEXT, id TEXT, value TEXT, updated INTEGER, PRIMARY KEY(paper,kind,id))`)
  const insert = db.prepare("INSERT INTO papers VALUES(?,'Same title','{}',0)")
  for (const id of [paper, other]) insert.run(id)
  return db
}

test('Paper history retains escaped links, handles inactive entries and rejects malformed data', (t) => {
  const db = library(t)
  const add = db.prepare("INSERT INTO records VALUES(?,'note',?,?,1)")
  const link = JSON.stringify({ linkedPapers: [paper], html: '<p>Tracked</p>' })
  add.run(other, 'escaped-owner', link.replace('aaaa', 'aa\\u0061a'))
  add.run(other, 'escaped-key', link.replace('linked', 'link\\u0065d'))
  add.run(other, 'inactive', JSON.stringify({ linkedPapers: [paper], archived: true, html: 'Old' }))
  add.run(other, 'unrelated', JSON.stringify({ title: paper, linkedPapers: [other] }))
  add.run(paper, 'local', JSON.stringify({ title: 'Here', html: 'Local' }))
  const list = () => history(db, { kind: 'note', paper, scope: 'paper', includeHome: true })
  assert.deepEqual(
    list()
      .map((r) => r.id)
      .sort(),
    ['escaped-key', 'escaped-owner', 'inactive', 'local'],
  )
  assert(
    list()
      .filter((r) => r.linked)
      .every((r) => r.owner === other),
  )
  assert.deepEqual(history(db, { kind: 'note', paper, scope: 'library', includeHome: false }).length, 4)
  add.run(other, 'bad', '{')
  assert.throws(list)
})

test('Deferred opening keeps off-window selections and never revives a hidden record', (t) => {
  const db = library(t)
  const add = db.prepare("INSERT INTO records VALUES(?,'note',?,?,?)")
  for (let i = 0; i < 90; i++) {
    add.run(
      paper,
      'n' + i,
      JSON.stringify({ title: i ? 'Title' : '', html: '<p>Text ' + i + '</p>', archived: i === 1 }),
      i,
    )
  }
  for (const key of ['n0', 'n1', 'n72', 'missing', null]) {
    assert.deepEqual(
      opening(db, paper, 'note', key, () => assert.fail('unexpected deferral')),
      opening(db, paper, 'note', key),
    )
  }
  const summary = revisit(db, { paper })
  assert.deepEqual(
    summary.note.map((n) => n.excerpt),
    ['Text 89', 'Text 88'],
  )
  assert.deepEqual(structuredClone(summary), summary)
  db.exec("UPDATE records SET value=json_set(value,'$.archived',1) WHERE updated>20")
  assert.equal(
    opening(db, paper, 'note', 'n0', () => 'worker'),
    'worker',
  )
  db.exec('DELETE FROM records WHERE updated>=24')
  assert.deepEqual(
    opening(db, paper, 'note', 'n0', () => null),
    opening(db, paper, 'note', 'n0'),
  )
})

test('An offset outside the filtered saved terms returns the full first page with its current version', (t) => {
  const db = library(t)
  const entries = Array.from({ length: 90 }, (_, i) => ({
    id: String(i),
    page: i + 1,
    text: i < 44 ? 'apple' : 'pear',
    star: true,
    answer: '熟',
    time: i,
  }))
  db.prepare("INSERT INTO records VALUES(?,'history','lens-v1',?,1)").run(
    paper,
    JSON.stringify({ entries }),
  )
  const first = savedPage(db, { q: 'apple' })
  assert.equal(first.items.length, 40)
  assert.deepEqual(savedPage(db, { q: 'apple', offset: 80 }), first)
  const second = savedPage(db, { q: 'apple', offset: 40 })
  assert.equal(second.items.length, 4)
  assert.equal(second.offset, 40)
  assert.equal(first.version, second.version)
  assert.notEqual(first.items[0].id, second.items[0].id)
  assert.deepEqual(savedPage(db, { q: 'missing', offset: 40 }), savedPage(db, { q: 'missing' }))
})

test('White space and dictionary normalization retain mixed script and line boundaries', () => {
  for (const a of [' ', '\t', '\r', '\n', '\u2028', '\u00a0', '\u3000']) {
    for (const b of ['', a, ' ', '\t', '\u00a0'])
      assert.equal(cleanText(' <b>甲' + a + b + 'B</b>'), '甲 B')
  }
  assert.equal(cleanText('A &amp; B&lt;i&gt;'), 'A & B<i>')
  assert.equal(normalize('A'.repeat(140)), 'A'.repeat(140))
  assert.equal(normalize('A'.repeat(141)), '')
  assert.equal(normalize('Ｆｉｇｕｒｅ'), 'Figure')
  assert.equal(normalize('evi-\ndence'), 'evidence')
})

test('Jumping through long result sets respects gaps, page boundaries and replacement results', async () => {
  const { paperMatcher, resultSlice } = await import('../src/paper-find.js')
  const pages = Array.from({ length: 600 }, (_, i) => ({ num: i + 1, body: 'x '.repeat(i % 7) + 'z' }))
  for (const term of ['x', 'z', 'missing']) {
    const scan = paperMatcher(term)(pages)
    let row
    do {
      row = scan.next()
    } while (!row.done)
    const matches = row.value
    const all = resultSlice(matches, 0, matches.total)
    for (let i = 0; i < 100; i++) {
      const start = (i * 701) % (matches.total + 1)
      assert.deepEqual(resultSlice(matches, start, 24), all.slice(start, start + 24))
    }
    assert.deepEqual(resultSlice(matches, matches.total, 1), [])
  }
})
