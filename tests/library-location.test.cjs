const { test } = require('node:test')
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path')
const assert = require('node:assert/strict')
const { Store } = require('../desktop/store.cjs')
const { prepareLibrary } = require('../desktop/library-location.cjs')
test('A failing copy leaves no selectable empty library; retries, existing libraries, and occupied folders', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-location-'))
  const original = new Store(path.join(root, 'primary'))
  t.after(() => {
    original.close()
    fs.rmSync(root, { recursive: true, force: true })
  })
  const book = original.importPDF(Buffer.from('%PDF-Example'), 'example.pdf')
  const target = path.join(root, 'PaperViz Library')
  const broken = {
    backup() {
      const b = original.backup()
      b.originals[book.id] = ''
      return b
    },
  }
  assert.throws(() => prepareLibrary(broken, target))
  assert.deepEqual(fs.readdirSync(root), ['primary'])
  assert.equal(prepareLibrary(original, target), 'created')
  assert.equal(prepareLibrary(broken, target), 'existing')
  const copy = new Store(target)
  try {
    assert.deepEqual(copy.read(book.id), original.read(book.id))
  } finally {
    copy.close()
  }
  const busy = path.join(root, 'occupied')
  fs.mkdirSync(busy)
  fs.writeFileSync(path.join(busy, 'memo.md'), 'hello')
  assert.throws(() => prepareLibrary(original, busy))
  assert.equal(fs.readFileSync(path.join(busy, 'memo.md'), 'utf8'), 'hello')
  fs.writeFileSync(path.join(busy, 'library.sqlite'), '')
  assert.throws(() => prepareLibrary(original, busy))
  assert.equal(fs.statSync(path.join(busy, 'library.sqlite')).size, 0)
  assert.equal(original.item(book.id).title, 'example')
})
