const { test } = require('node:test')
const assert = require('node:assert/strict')
const { mkdtempSync, rmSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { Store } = require('../desktop/store.cjs')
const { change } = require('../desktop/translation.cjs')

const key = (n, lang = 'zh') => lang + '-' + n + '-0'
const original = (n) => 'P. ' + n + ' "},\\n 龍 Ω 𝛼\n{"sources":{'
const translated = (n) => '译文 ' + n + ' 🌐\\n\u0000 "stamp": Ⅲ\t\n'
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'durable-translation-'))
  const store = new Store(root)
  t.after(() => {
    store.close()
    rmSync(root, { recursive: true, force: true })
  })
  return (name) => {
    const paper = store.importPDF(Buffer.from('%PDF-1.4\n' + name + '\n%%EOF'), name + '.pdf').id
    const page = (n, text = original(n), extras = {}) =>
      store.index(paper, n, { body: text, blocks: [{ text }], ...extras })
    for (let n = 1; n <= 12; n++) page(n)
    const read = () => store.records(paper, true).tr?.[0]
    const write = (expected, stamp, delta) =>
      change(store, { paper, expected, stamp, value: JSON.stringify(delta) })
    const add = (expected, n, stamp = 'v' + n, lang = 'zh') =>
      write(expected, stamp, {
        items: { [key(n, lang)]: translated(n) },
        sources: { [key(n, lang)]: original(n) },
      })
    return { store, paper, page, read, write, add }
  }
}

test('ordinary commits preserve Unicode, escaping, maps, marks and both targets on disk', (t) => {
  const { store, paper, read, write, add } = fixture(t)('Unicode')
  let stamp = null
  for (const n of [1, 3, 2, 6]) {
    stamp = add(stamp, n, '版 ' + n + ' "🌐"\n').stamp
    assert.equal(read().stamp, stamp)
    assert.equal(read().items[key(n)], translated(n))
    assert.equal(read().sources[key(n)], original(n))
  }
  stamp = write(stamp, 'marked', { high: { [key(3)]: 'linked' }, sources: { [key(3)]: original(3) } }).stamp
  stamp = write(stamp, 'terms', { glossary: 'observed = 观察' }).stamp
  stamp = add(stamp, 2, 'en', 'en').stamp
  stamp = add(stamp, 5).stamp
  stamp = write(stamp, 'new', { items: { [key(2)]: 'revision' }, sources: { [key(2)]: original(2) } }).stamp
  add(stamp, 4)
  const value = read()
  assert.equal(value.glossary, 'observed = 观察')
  assert.equal(value.high[key(3)], 'linked')
  assert.equal(value.items[key(2)], 'revision')
  assert.equal(value.items[key(2, 'en')], translated(2))
  assert.equal(value.items[key(4)], translated(4))
  const raw = store.db
    .prepare("SELECT value,typeof(value) AS type FROM records WHERE paper=? AND kind='tr'")
    .get(paper)
  assert.equal(raw.type, 'text')
  assert.deepEqual({ ...JSON.parse(raw.value), id: 'all' }, value)
})

test('a restored row with the same stamp and rowid cannot be overwritten from stale bytes', (t) => {
  const { store, paper, read, add } = fixture(t)('Restore')
  add(null, 1)
  add('v1', 2)
  const external = { ...read(), custom: { nested: ['earlier'] }, glossary: 'restored' }
  external.items[key(1)] = 'edited elsewhere'
  delete external.id
  store.db
    .prepare("UPDATE records SET value=? WHERE paper=? AND kind='tr'")
    .run(JSON.stringify(external), paper)
  add('v2', 3)
  add('v3', 4)
  assert.equal(read().items[key(1)], 'edited elsewhere')
  assert.equal(read().glossary, external.glossary)
  assert.deepEqual(read().custom, external.custom)
  assert.throws(() => add('v2', 5), /Translation changed/)
  assert.equal(read().stamp, 'v4')
})

test('a legacy numeric property, mixed sources and arbitrary key order use normal JSON updates', (t) => {
  const { store, paper, read, add } = fixture(t)('Import')
  const legacy = {
    17: 'unknown',
    items: { [key(1)]: translated(1) },
    sources: { [key(1)]: original(1) },
    stamp: 'seed',
  }
  store.save(paper, 'tr', 'all', legacy)
  add('seed', 2)
  add('v2', 3)
  const updated = read()
  assert.equal(updated[17], 'unknown')
  for (const n of [1, 2, 3]) assert.equal(updated.sources[key(n)], original(n))
})

test('an aborted append, changed OCR layer and deleted paper never advance the last good stamp', (t) => {
  const { store, paper, page, read, add, write } = fixture(t)('Interrupted')
  add(null, 1)
  add('v1', 2)
  const prior = read()
  store.db.exec(
    "CREATE TEMP TRIGGER halt AFTER UPDATE ON records BEGIN SELECT RAISE(ABORT,'disk error'); END",
  )
  assert.throws(() => add('v2', 3), /disk error/)
  store.db.exec('DROP TRIGGER halt')
  assert.deepEqual(read(), prior)
  page(3, 'altered')
  assert.throws(() => add('v2', 3), /Source changed/)
  page(3)
  add('v2', 3)
  page(4, original(4), { ocrVersion: 'scan', ocrActive: true })
  assert.throws(() => add('v3', 4), /Source changed/)
  write('v3', 'scan', {
    items: { [key(4)]: translated(4) },
    sources: { [key(4)]: original(4) },
    editions: { 4: 'scan' },
  })
  add('scan', 5)
  assert.equal(read().items[key(4)], undefined)
  assert.equal(read().variants[key(4)][0].text, translated(4))
  store.patch(paper, { deleted: Date.now() })
  assert.throws(() => add('v5', 6), /Translation changed/)
  assert.equal(read().stamp, 'v5')
})

test('interleaved papers with the same stamps keep independent records', (t) => {
  const open = fixture(t)
  const a = open('A'),
    b = open('B')
  for (let n = 1; n <= 6; n++) {
    const expected = n === 1 ? null : 'v' + (n - 1)
    a.add(expected, n)
    b.add(expected, n, 'v' + n, 'en')
  }
  assert.equal(a.read().items[key(4, 'en')], undefined)
  assert.equal(b.read().items[key(4)], undefined)
  assert.equal(a.read().items[key(4)], translated(4))
  assert.equal(b.read().items[key(4, 'en')], translated(4))
})

test('a silently skipped update cannot be acknowledged on either write path', (t) => {
  const { store, read, add } = fixture(t)('Ignored')
  add(null, 1)
  const prior = read()
  store.db.exec('CREATE TEMP TRIGGER ignoreWrite BEFORE UPDATE ON records BEGIN SELECT RAISE(IGNORE); END')
  assert.throws(() => add('v1', 2), /Translation changed/)
  assert.throws(() => add('v1', 1, 'replace'), /Translation changed/)
  assert.deepEqual(read(), prior)
  store.db.exec('DROP TRIGGER ignoreWrite')
  add('v1', 2)
  assert.equal(read().stamp, 'v2')
})
