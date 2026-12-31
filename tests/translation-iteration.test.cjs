const test = require('node:test')
const assert = require('node:assert/strict')
const { DatabaseSync } = require('node:sqlite')
const { change } = require('../desktop/translation.cjs')
const { translationView, translationBlocks } = require('../src/translation-jobs.js')
const { adjacentPassage, translationHighlights } = require('../src/translation-session.js')

test('large translation views skip missing pages, rebind OCR and reject noncanonical mark keys', () => {
  const pages = Array.from({ length: 9000 }, (_, i) => ({
    num: i + 1,
    width: 600,
    height: 800,
    blocks: [{ text: 'fragment ' + i }],
  }))
  const view = translationView()
  const first = view(pages, 'zh')
  assert.deepEqual(first.all, translationBlocks(pages, 'zh'))
  const old = first.blocks.get('zh-8921-0')
  assert.equal(old, first.all[8920])
  for (const bad of [
    'zh-08921-0',
    'zh-8921-00',
    'en-8921-0',
    'zh-8921-0-0',
    8,
    null,
    'zh-8921-0\0',
    'zh-8921-0 ',
  ])
    assert.equal(first.blocks.get(bad), undefined)
  pages[8920] = { ...pages[8920], ocrVersion: 'new', ocrActive: true, blocks: [{ text: 'scanned' }] }
  delete pages[50]
  const next = view(pages, 'en')
  assert.equal(next.all.length, 8999)
  assert.equal(next.blocks.get('en-8921-0').ocrVersion, 'new')
  assert.equal(next.blocks.get(old.key), undefined)
  assert.equal(first.blocks.get(old.key), old)
  assert.equal(adjacentPassage(first.indexed, pages, 8921, { ...old }, 1), first.all[8921])
  const high = Object.assign(Object.create({ inherited: true }), { [old.key]: true })
  assert.deepEqual(translationHighlights(high, [], first.blocks), { [old.key]: true })
})

test('same-page commits revalidate the stored source, OCR snapshot and tombstones on every transaction', (t) => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const paper = 'd'.repeat(64)
  db.exec(
    'CREATE TABLE papers(id TEXT, deleted INTEGER); CREATE TABLE pages(paper TEXT,num INTEGER,layout TEXT); CREATE TABLE records(paper TEXT,kind TEXT,id TEXT,value TEXT,updated INTEGER)',
  )
  db.prepare('INSERT INTO papers VALUES(?,0)').run(paper)
  db.prepare("INSERT INTO records VALUES(?,'tr','all',?,0)").run(paper, JSON.stringify({ stamp: '0' }))
  db.prepare('INSERT INTO pages VALUES(?,1,?)').run(paper, JSON.stringify({ blocks: [{ text: 'before' }] }))
  const edit = (expected, source = 'before') =>
    change(
      { db, tx: (fn) => fn() },
      {
        paper,
        stamp: String(expected + 1),
        expected: String(expected),
        value: JSON.stringify({ sources: { 'zh-1-0': source }, items: { 'zh-1-0': '译文' } }),
      },
    )
  const replace = (text, other = {}) =>
    db.prepare('UPDATE pages SET layout=?').run(JSON.stringify({ blocks: [{ text }], ...other }))
  edit(0)
  edit(1)
  replace('after')
  assert.throws(() => edit(2), /Source changed/)
  edit(2, 'after')
  replace('after', { ocrVersion: 'v2', ocrActive: true })
  assert.throws(() => edit(3, 'after'), /Source changed/)
  db.exec('DELETE FROM pages')
  assert.throws(() => edit(3, 'after'), /Source changed/)
  db.exec('UPDATE papers SET deleted=1')
  assert.throws(() => edit(3, 'after'), /Translation changed/)
  assert.equal(JSON.parse(db.prepare('SELECT value FROM records').get().value).stamp, '3')
})

test('plain prose shortcut preserves operators, padded extrema, symbols and grouped expressions', () => {
  const { verbatim } = require('../src/translator.js')
  for (const s of ['arg     min', 'argmax', 'x + y', 'dX / dY', 'sin(x)', 'α', '42', '(x) = y'])
    assert.equal(verbatim(s), true, s)
  for (const s of ['Risk score 0.92', 'Section 3.1', 'I', 'Table IV', 'The argument.'])
    assert.equal(verbatim(s), false, s)
})
