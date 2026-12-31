'use strict'
const { test } = require('node:test'),
  assert = require('node:assert/strict')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { Store } = require('../desktop/store.cjs')
const { planLibrary } = require('../desktop/library-location.cjs')
function isolated(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-switch-'))
  const source = new Store(path.join(tmp, 'old'))
  const target = path.join(tmp, 'PaperViz Library')
  t.after(() => {
    source.close()
    fs.rmSync(tmp, { recursive: true, force: true })
  })
  return { source, target, tmp }
}
test('No writes at planning. An edit between folder selection and actual close survives the move', (t) => {
  const { source, target } = isolated(t)
  const { id } = source.importPDF(Buffer.from('%PDF-switch'), 'old')
  const commit = planLibrary(source, target)
  assert.equal(fs.existsSync(target), false)
  source.save(id, 'note', 'after', { html: 'Last thought' })
  assert.equal(commit(), 'created')
  const copy = new Store(target)
  try {
    assert.equal(copy.records(id).note[0].html, 'Last thought')
    assert.equal(source.records(id).note[0].html, 'Last thought')
  } finally {
    copy.close()
  }
})
test('Do not follow a replacement, an aliased original subfolder or an unexpected existing library', (t) => {
  const { source, target, tmp } = isolated(t)
  const alias = path.join(tmp, 'alias')
  fs.symlinkSync(source.root, alias, 'junction')
  assert.throws(() => planLibrary(source, path.join(alias, 'nested')))
  const commit = planLibrary(source, target)
  const next = new Store(target)
  next.close()
  assert.throws(commit, /folder/)
  const replace = planLibrary(source, target)
  fs.renameSync(target, target + '-old')
  const other = new Store(target)
  other.close()
  assert.throws(replace, /folder/)
  assert.equal(planLibrary(source, target)(), 'existing')
})

test('direct open requires the exact database and never creates a library in an empty directory', (t) => {
  const { source, target, tmp } = isolated(t)
  assert.throws(() => planLibrary(source, target, { open: true }), /library.sqlite/)
  fs.mkdirSync(target)
  assert.throws(() => planLibrary(source, target, { open: true }), /library.sqlite/)
  assert.deepEqual(fs.readdirSync(target), [])
  const active = path.join(tmp, 'Reading room')
  const other = new Store(active)
  other.close()
  const open = planLibrary(source, active, { open: true })
  fs.renameSync(path.join(active, 'library.sqlite'), path.join(tmp, 'elsewhere.sqlite'))
  assert.throws(open)
  assert(!fs.existsSync(path.join(active, 'library.sqlite')))
})

test('separate restore leaves neither partial data nor a new path on failure or replacement', (t) => {
  const { source, tmp } = isolated(t)
  const { recoveryTarget } = require('../desktop/library-location.cjs')
  const target = recoveryTarget(tmp)
  const { id } = source.importPDF(Buffer.from('%PDF-isolated'), 'Alone')
  const pack = source.backup()
  pack.originals[id] = Buffer.from('%PDF-substitute').toString('base64')
  const commit = planLibrary(source, target, { restore: pack })
  assert.equal(fs.existsSync(target), false)
  assert.throws(commit, /PDF/)
  assert.deepEqual(fs.readdirSync(tmp), ['old'])
  assert.equal(source.read(id).toString(), '%PDF-isolated')
  const actual = planLibrary(source, target, { restore: source.backup() })
  fs.mkdirSync(target)
  assert.throws(actual)
  assert.deepEqual(fs.readdirSync(target), [])
  assert.throws(() => planLibrary(source, target, { restore: source.backup() }))
  assert.throws(() => planLibrary(source, recoveryTarget(tmp), { restore: { format: 'not-paperviz' } }))
})

test('an unavailable path is replaced only after a recognized database actually opens', (t) => {
  const { source, tmp, target } = isolated(t)
  const { reconnect } = require('../desktop/library-location.cjs')
  let remembered = source.root
  const remember = (path) => {
    remembered = path
  }
  assert.throws(() => reconnect(target, remember))
  assert.equal(fs.existsSync(target), false)
  fs.mkdirSync(path.join(target, 'originals'), { recursive: true })
  const file = path.join(target, 'library.sqlite')
  fs.writeFileSync(file, 'Damaged example, never write here.')
  assert.throws(() => reconnect(target, remember))
  assert.equal(fs.readFileSync(file, 'utf8'), 'Damaged example, never write here.')
  assert.equal(remembered, source.root)
  fs.unlinkSync(file)
  const { DatabaseSync } = require('node:sqlite')
  const wrong = new DatabaseSync(file)
  wrong.exec('PRAGMA user_version=1; CREATE TABLE papers(id TEXT PRIMARY KEY);')
  wrong.close()
  assert.throws(() => reconnect(target, remember))
  assert.equal(remembered, source.root)
  const good = path.join(tmp, 'Returned disk')
  new Store(good).close()
  assert.throws(
    () =>
      reconnect(good, () => {
        throw Error('Location file read only')
      }),
    /read only/,
  )
  const restored = reconnect(good, remember)
  assert.equal(remembered, good)
  assert.equal(restored.root, good)
  restored.close()
})
