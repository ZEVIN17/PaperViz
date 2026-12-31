const test = require('node:test'),
  assert = require('node:assert/strict')
const { Store, atomic, hash } = require('../desktop/store.cjs')
const fs = require('fs'),
  path = require('path'),
  os = require('os')
const pdf = fs.readFileSync(path.join(__dirname, '../sample/The-Reading-Gap.pdf'))
function setup(t) {
  let root = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-books-'))
  let store = new Store(root)
  t.after(() => {
    if (store.db.isOpen) store.close()
    fs.rmSync(root, { recursive: true, force: true })
  })
  return store
}
test('same bytes, revised file and folders preserve source identity', (t) => {
  const db = setup(t),
    a = db.importPDF(pdf, '样例.pdf', { folder: 'x' })
  const b = db.importPDF(pdf, 'other.pdf')
  assert(b.duplicate)
  assert.equal(a.id, b.id)
  const c = db.importPDF(Buffer.concat([pdf, Buffer.from('\n% new version')]), '样例.pdf')
  assert.notEqual(a.id, c.id)
  db.set('folders', [{ name: '研究', id: 'x' }])
  db.removeFolder('x')
  assert.equal(db.item(a.id).metadata.folder, null)
  assert.equal(db.list().papers.length, 2)
  assert.throws(() => db.purge(a.id))
  db.patch(a.id, { deleted: Date.now() })
  db.patch(a.id, { deleted: 0 })
  assert.deepEqual(db.read(a.id), pdf)
  db.patch(a.id, { deleted: 1 })
  db.purge(a.id)
  assert.equal(db.item(a.id), undefined)
  assert.equal(hash(db.read(c.id)), c.id)
})
test('snapshot into a clean library, idempotency and citation integrity', (t) => {
  let db = setup(t),
    other = setup(t),
    a = db.importPDF(pdf, '本地.pdf')
  db.set('selection', { text: 'private' })
  db.set('prefs', { theme: 'dark' })
  db.save(a.id, 'note', 'n1', { html: '<a href="paperviz://open/' + a.id + '?page=3">出处</a>' })
  db.index(a.id, 3, { body: '有用 12 seconds', blocks: [{ text: '有用 12 seconds', y: 0.36 }] })
  db.patch(a.id, { metadata: { page: 3, offset: 0.36, history: [1, 2] } })
  const pack = db.backup()
  assert.equal(other.restore(pack), 1)
  assert.equal(other.restore(pack), 0)
  assert.equal(other.list('有用').papers.length, 1)
  assert.equal(other.pages(a.id)[0].num, 3)
  assert(other.records(a.id).note[0].html.includes(a.id + '?page=3'))
  assert.deepEqual(other.read(a.id), pdf)
  assert.equal(other.get('selection'), undefined)
  assert.equal(other.item(a.id).metadata.offset, 0.36)
  assert.equal(other.get('prefs').theme, 'dark')
})
test('missing and modified original roll back the entire restore', (t) => {
  const db = setup(t),
    other = setup(t)
  db.importPDF(pdf, '1.pdf')
  let a = db.importPDF(Buffer.concat([pdf, Buffer.from('\n')]), '2.pdf')
  for (let v of [null, pdf.toString('base64')]) {
    const pack = db.backup()
    pack.originals[a.id] = v
    assert.throws(() => other.restore(pack))
    assert.equal(other.list().papers.length, 0)
    assert.equal(fs.readdirSync(other.dir).length, 0)
  }
})
test('legacy export, atomic rollback, highlights, notes, translation and optional sessions', (t) => {
  const db = setup(t)
  let web = {
    format: 'paperviz-web/1',
    projects: [{ name: '原有课题', id: 'P', color: '#806640' }],
    papers: [
      {
        id: 'old',
        project_id: 'P',
        title: '文章',
        pdf: pdf.toString('base64'),
        sha256: hash(pdf),
        translation: pdf.toString('base64'),
        notes: [{ id: 1, content: '手写区' }],
        highlights: [{ page_number: 2, rects: [{ left: 0.2, top: 0.2, width: 0.3, height: 0.04 }] }],
        sessions: [{ id: 2, messages: [{ role: 'user', content: '为什么' }] }],
      },
      { title: 'missing' },
    ],
  }
  assert.throws(() => db.restore(web))
  assert.deepEqual(db.list().folders, [])
  assert.equal(fs.readdirSync(db.dir).length, 0)
  web.papers.pop()
  assert.equal(db.restore(web), 1)
  assert.equal(db.restore(web), 0)
  assert.equal(db.list().folders.length, 1)
  const r = db.records(hash(pdf))
  assert.equal(r.note[0].html, '手写区')
  assert.equal(r.chat[0].messages[0].content, '为什么')
  assert.equal(r.marks[0].items[0].rects[0].page, 2)
  assert.equal(r.legacy[0].data, pdf.toString('base64'))
})
test('corruption and failure never substitute a different document', (t) => {
  const db = setup(t)
  const a = db.importPDF(pdf, 'a.pdf')
  fs.writeFileSync(db.file(a.id), 'changed')
  assert.throws(() => db.read(a.id))
  assert.throws(() => db.file('../../notes'))
  db.importPDF(pdf, 'a.pdf')
  assert.deepEqual(db.read(a.id), pdf)
  assert.throws(() => db.importPDF(Buffer.from('no'), 'no.pdf'))
  const target = path.join(db.root, 'storage')
  fs.writeFileSync(target, 'prior')
  t.mock.method(fs, 'writeFileSync', () => {
    throw Object.assign(Error('No space'), { code: 'ENOSPC' })
  })
  assert.throws(() => atomic(target, pdf), { code: 'ENOSPC' })
  assert.equal(fs.readFileSync(target, 'utf8'), 'prior')
})
test('write failure leaves the previous note intact', (t) => {
  const db = setup(t),
    { id } = db.importPDF(pdf, 'a.pdf')
  db.save(id, 'note', 'n', { html: 'last good' })
  db.db.exec('PRAGMA query_only=1')
  assert.throws(() => db.save(id, 'note', 'n', { html: 'cannot persist' }))
  assert.equal(db.records(id).note[0].html, 'last good')
})
test('untrusted restoration cannot write through symlinks', { skip: process.platform === 'win32' }, (t) => {
  const db = setup(t),
    other = setup(t),
    { id } = db.importPDF(pdf, 'a.pdf')
  const target = path.join(other.root, 'external.pdf')
  fs.writeFileSync(target, 'outside')
  fs.symlinkSync(target, other.file(id))
  assert.throws(() => other.restore(db.backup()))
  assert.equal(fs.readFileSync(target, 'utf8'), 'outside')
})
test('single change, multiple changes and exact reference numbers', async () => {
  const { references, scope } = await import('../src/evidence.js')
  const pages = [
    { num: 1, blocks: [{ text: 'Both components changed in Figure 4.' }, { text: 'See Figure 42.' }] },
    { num: 2, blocks: [{ text: 'Table 4 reports effects of a single change.' }] },
  ]
  let links = references(pages, { text: 'Fig. 4. A comparison of several configurations' })
  assert.equal(links.length, 1)
  assert.equal(scope(links[0].text), 'joint')
  assert.equal(scope(references(pages, { text: 'Table 4. Costs' })[0].text), 'single')
  assert.equal(scope('A result is reported.'), 'unknown')
})
