'use strict'
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { DatabaseSync } = require('node:sqlite')
const { link, parse, find } = require('../../desktop/note-link.cjs')
test('Markdown destinations disambiguate note keys, languages, papers and kinds', () => {
  const db = new DatabaseSync(':memory:')
  try {
    db.exec('CREATE TABLE records (paper TEXT, kind TEXT, id TEXT, PRIMARY KEY(paper,kind,id))')
    const put = db.prepare('INSERT INTO records VALUES(?,?,?)')
    const paper = 'a'.repeat(64),
      other = 'b'.repeat(64)
    const key = '我的便笺\n/(3)?#[] 🧪'
    const uri = link(paper, key)
    const target = parse(new URL(uri))
    assert(!uri.includes('3)?') && !uri.includes(encodeURIComponent(key)))
    assert.deepEqual(target, { type: 'open-note', paper, token: new URL(uri).searchParams.get('note') })
    for (const bad of [
      uri + '&page=1',
      uri + '&note=123',
      uri + '#mark',
      uri.replace('open', 'me@open'),
      uri.replace('open', 'open:7'),
      uri + '0',
    ])
      assert.equal(parse(new URL(bad)), undefined)
    put.run(paper, 'chat', key)
    put.run(other, 'note', key)
    put.run(paper, 'note', key + '\0tail')
    assert.equal(find(db, target), null)
    put.run(paper, 'note', key)
    assert.equal(find(db, target), key)
    assert.equal(find(db, { ...target, paper: other }), null)
    assert.equal(find(db, parse(new URL(link(other, key)))), key)
    assert.equal(link(paper, key + '\0'), undefined)
  } finally {
    db.close()
  }
})
