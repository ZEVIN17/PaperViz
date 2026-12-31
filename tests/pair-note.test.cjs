'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { Store } = require('../desktop/store.cjs')
const { query } = require('../desktop/passages.cjs')
const { savePair } = require('../desktop/pair-note.cjs')
const { entries, history, commit } = require('../desktop/entries.cjs')
const { snapshot, render, nameOf } = require('../desktop/connect/reading-note.cjs')
function empty(t) {
  const home = mkdtempSync(path.join(tmpdir(), 'pv-pairs-'))
  const store = new Store(home)
  t.after(() => {
    store.close()
    rmSync(home, { recursive: true, force: true })
  })
  return store
}
function setup(t) {
  const store = empty(t)
  const ids = ['one', 'two'].map((s) => store.importPDF(Buffer.from('%PDF-' + s), s + '.pdf').id)
  const texts = ['A <img onload="alert(1)"> & 影响 rates', 'A page about 影响 rates, not coverage.']
  ids.forEach((id, i) =>
    store.index(id, i + 1, { body: texts[i], blocks: [{ text: 'title' }, { text: texts[i], y: 0.38 }] }),
  )
  const hits = query(store.db, { q: '影响 RATES' }, false).sort((a, b) => a.page - b.page)
  return { store, hits, ids }
}
test('Verified excerpts create just one editable note, linked and mirrored with both source links', (t) => {
  const {
    store,
    hits,
    ids: [a, b],
  } = setup(t)
  store.patch(a, { title: 'New <title>' })
  hits[0].title = 'untrusted'
  const { id, owner, created } = savePair(store, { hits, lang: 'zh' })
  assert(created)
  assert.equal(a, owner)
  const note = entries(store.db, a, 'note', id)
  assert.equal(note.topic, '跨篇对读')
  assert.deepEqual(note.linkedPapers, [b])
  assert.doesNotMatch(note.html, /untrusted|<title>|<img/)
  assert.match(note.html, /A · New &lt;title&gt;/)
  assert.match(note.html, /data-block="1" data-y="0.38"/)
  assert.equal(entries(store.db, b, 'note').length, 0)
  assert.equal(history(store.db, { kind: 'note', paper: b, scope: 'paper' })[0].id, id)
  const data = snapshot(store.db, a)
  const md = render(data, nameOf(data), false)
  assert.deepEqual(md.ids, ['note:' + id])
  for (const hit of hits)
    assert(
      md.body.includes(
        'paperviz://open/' + hit.paper + '?page=' + hit.page + '&text=' + encodeURIComponent(hit.match),
      ),
    )
  commit(store, {
    paper: a,
    kind: 'note',
    id,
    value: { ...note, html: note.html + '<p>My analysis</p>', stamp: 'second', topic: 'review' },
    edit: { expected: note.stamp, recovery: 'copy' },
  })
  assert.deepEqual(savePair(store, { hits: hits.toReversed() }), { id, owner: a, created: false })
  const restored = empty(t)
  restored.restore(store.backup())
  assert.equal(savePair(restored, { hits }).created, false)
  assert.equal(entries(restored.db, a, 'note').length, 1)
  assert.equal(entries(restored.db, a, 'note', id).topic, 'review')
  assert.match(entries(restored.db, a, 'note', id).html, /My analysis/)
  assert.equal(entries(restored.db, b, 'note').length, 0)
})
test('Removed, replaced, forged and duplicate passages leave no partial row', (t) => {
  const {
    store,
    hits,
    ids: [a, b],
  } = setup(t)
  for (const part of [{ match: 'rates' }, { left: 'fake' }, { block: 0 }, { page: 3 }, { match: '\uD800' }])
    assert.throws(() => savePair(store, { hits: [hits[0], { ...hits[1], ...part }] }))
  assert.throws(() => savePair(store, { hits: [hits[0], hits[0]] }), /distinct/)
  assert.throws(
    () => savePair(store, { hits: [hits[0], query(store.db, { q: 'img' }, false)[0]] }),
    /distinct/,
  )
  store.patch(b, { deleted: 1 })
  assert.throws(() => savePair(store, { hits }), /removed/)
  store.patch(b, { deleted: 0 })
  store.index(b, 2, { body: 'ocr replacement', blocks: [] })
  assert.throws(() => savePair(store, { hits }), /changed/)
  for (const owner of [a, b]) assert.deepEqual(entries(store.db, owner, 'note'), [])
})
test('A deliberate unlink, archive, trash or a foreign id collision is never undone', (t) => {
  const {
    store,
    hits,
    ids: [a, b],
  } = setup(t)
  const { id } = savePair(store, { hits })
  const note = { ...entries(store.db, a, 'note', id), linkedPapers: [] }
  store.save(a, 'note', id, note)
  savePair(store, { hits })
  assert.deepEqual(history(store.db, { kind: 'note', paper: b, scope: 'paper' }), [])
  for (const part of [{ archived: true }, { deletedAt: 100 }, { pairKey: null }]) {
    store.save(a, 'note', id, { ...note, ...part })
    assert.throws(() => savePair(store, { hits: hits.toReversed() }))
    assert.deepEqual(entries(store.db, a, 'note', id), { ...note, ...part })
  }
  assert.equal(entries(store.db, b, 'note').length, 0)
})
test('Surrogate-pair boundaries and body-only hits work across pages in one paper', (t) => {
  const {
    store,
    ids: [a],
  } = setup(t)
  const body =
    'prefix'.repeat(8) + '🔍' + 'x'.repeat(103) + 'needle' + 'x'.repeat(159) + '🔍' + 'after'.repeat(10)
  for (const num of [4, 5]) store.index(a, num, { body, blocks: [] })
  const hits = query(store.db, { q: 'needle', mode: 'reading' }, false)
  assert.equal(hits[0].block, -1)
  assert(hits[0].left.startsWith('…🔍'))
  assert(hits[0].right.endsWith('🔍…'))
  const note = savePair(store, { hits })
  assert.deepEqual(entries(store.db, a, 'note', note.id).linkedPapers, [])
})
test('Equal titles and identical subtitles on different PDFs receive distinct local labels', (t) => {
  const { store, hits, ids } = setup(t)
  for (const id of ids) store.patch(id, { title: 'Same study', subtitle: '<Edition> & 2' })
  for (const hit of hits) hit.subtitle = 'wrong label'
  const saved = savePair(store, { hits })
  const entry = entries(store.db, saved.owner, 'note', saved.id)
  assert.doesNotMatch(entry.html, /wrong label|<Edition>/)
  for (const id of ids) {
    const label = 'PDF ' + id.slice(0, 8)
    assert(entry.html.includes(label + ' · &lt;Edition&gt; &amp; 2 · Same study'))
    assert(entry.title.includes(label))
  }
  store.patch(ids[0], { subtitle: 'renamed after collecting evidence' })
  assert.equal(savePair(store, { hits }).created, false)
  assert.deepEqual(entries(store.db, saved.owner, 'note', saved.id), entry)
})
