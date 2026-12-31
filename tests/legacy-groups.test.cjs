'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path')
const { Store, hash } = require('../desktop/store.cjs')
function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-web-'))
  const db = new Store(dir)
  t.after(() => {
    db.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  return db
}
const pdf = (n) => Buffer.from('%PDF-web-' + n)
const base = (n) => pdf(n).toString('base64')
const pack = () => ({
  format: 'paperviz-web/1',
  projects: [
    { id: 'p', name: 'Methods' },
    { id: 'b', name: 'Results' },
  ],
  papers: ['p', 'b', 'b'].map((project_id, i) => ({
    title: 'Web ' + i,
    author: 'Writer ' + i,
    id: 'old-' + i,
    project_id,
    pdf: base('A'),
    translation: base(i === 0 ? 'en' : 'zh'),
    notes: [{ id: 1, content: 'thought ' + i }],
    sessions: [{ id: 1, title: 'why ' + i, messages: [] }],
    highlights: [
      { id: 1, page_number: i + 1, rects: [{ left: 0.2, top: 0.1, width: 0.25, height: 0.05 }] },
    ],
  })),
})
test('one original retains every project, note, thread, mark and distinct translation across native transfer', (t) => {
  const db = setup(t),
    to = setup(t)
  const data = pack(),
    id = hash(pdf('A'))
  db.set('folders', [{ id: 'p', name: 'My own' }])
  assert.deepEqual(db.restoreReport(data), { imported: 1, combined: 2, skipped: 0 })
  assert.deepEqual(fs.readdirSync(db.dir), [id + '.pdf'])
  const local = db.item(id)
  assert.notEqual(local.metadata.folder, 'p')
  assert.equal(local.metadata.legacySources[1].title, 'Web 1')
  assert.deepEqual(to.restoreReport(db.backup()), { imported: 1, skipped: 0, combined: 0 })
  const r = to.records(id)
  assert.deepEqual(r.note.map((x) => x.html).sort(), ['thought 0', 'thought 1', 'thought 2'])
  assert.deepEqual(r.chat.map((x) => x.title).sort(), ['why 0', 'why 1', 'why 2'])
  assert.equal(r.chat.find((x) => x.title === 'why 1').topic, 'Results')
  assert.equal(new Set(r.marks[0].items.map((m) => m.id)).size, 3)
  assert.deepEqual(
    r.marks[0].items.map((m) => m.rects[0].page),
    [1, 2, 3],
  )
  assert.deepEqual(r.legacy.map((x) => x.data).sort(), [base('en'), base('zh')].sort())
  const before = db.backup()
  assert.deepEqual(db.restoreReport(data), { imported: 0, combined: 0, skipped: 3 })
  assert.deepEqual(db.backup(), before)
})
test('a corrupt secondary translation rolls back all new files but preserves a preexisting unindexed PDF', (t) => {
  const db = setup(t),
    data = pack(),
    pathA = db.file(hash(pdf('A')))
  fs.writeFileSync(pathA, pdf('A'))
  data.papers.unshift({ id: 'other', title: 'B', pdf: base('B') })
  data.papers.at(-1).translation = 'not-a-pdf'
  assert.throws(() => db.restoreReport(data), /译本/)
  assert.deepEqual(db.list().papers, [])
  assert.deepEqual(db.list().folders, [])
  assert.deepEqual(fs.readdirSync(db.dir), [path.basename(pathA)])
  assert.deepEqual(fs.readFileSync(pathA), pdf('A'))
})
test('existing data and trashed papers take precedence, new work imports independently', (t) => {
  const db = setup(t)
  const { id } = db.importPDF(pdf('A'), 'original')
  db.save(id, 'note', '1', { html: 'my new notes' })
  db.organize([id], 'trash')
  const data = pack()
  data.papers.push({ title: 'One more', pdf: base('C'), notes: [{ id: 1, content: 'new' }] })
  assert.deepEqual(db.restoreReport(data), { imported: 1, combined: 0, skipped: 3 })
  assert(db.item(id).deleted)
  assert.deepEqual(db.records(id).note, [{ id: '1', html: 'my new notes' }])
  assert.equal(db.records(hash(pdf('C'))).note[0].html, 'new')
})
