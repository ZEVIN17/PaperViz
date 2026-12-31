const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path'),
  fs = require('node:fs'),
  os = require('node:os')
const { spawnSync } = require('node:child_process')
const { Store } = require('../desktop/store.cjs')
function dir(t, cleanup = () => {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-purge-'))
  t.after(() => {
    cleanup()
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  })
  return root
}
function setup(t) {
  let store
  store = new Store(dir(t, () => store?.close()))
  const ids = ['a', 'b', 'c'].map((k) => store.importPDF(Buffer.from('%PDF-' + k), k).id)
  for (const id of ids) store.save(id, 'note', 'same', { html: id })
  return { store, ids }
}
test('an invalid group or missing folder cancels the entire organization change', (t) => {
  const { store, ids } = setup(t)
  store.set('folders', [{ id: 'project', name: 'One' }])
  store.organize(ids, 'move', 'project')
  store.organize([ids[2]], 'trash')
  assert.throws(() => store.organize(ids, 'trash'))
  assert.throws(() => store.organize(ids.slice(0, 2), 'move', 'deleted'))
  assert.throws(() => store.purge([ids[2], ids[0]]))
  assert.equal(store.list().papers.filter((p) => !p.deleted).length, 2)
  for (const id of ids) {
    assert(store.read(id))
    assert.equal(store.item(id).metadata.folder, 'project')
  }
})
test('busy second PDF restores the removed first file, all notes, and the pinned source', (t) => {
  const { store, ids } = setup(t)
  store.set('pin', { paper: ids[0], page: 1 })
  store.organize(ids, 'trash')
  const rm = fs.rmSync
  const fault = t.mock.method(fs, 'rmSync', (f, o) => {
    if (f === store.file(ids[1])) throw Object.assign(Error('locked'), { code: 'EBUSY' })
    return rm(f, o)
  })
  assert.throws(() => store.purge(ids), /locked/)
  fault.mock.restore()
  for (const id of ids) {
    assert(store.read(id))
    assert.equal(store.records(id).note[0].html, id)
    assert(store.item(id).deleted)
  }
  assert.equal(store.get('pin').paper, ids[0])
  assert.equal(store.purge(ids).deleted, 3)
  assert.deepEqual(store.list().papers, [])
  assert.equal(store.get('pin'), null)
})
for (const cut of ['before', 'after'])
  test('a kill ' + cut + ' commit is recovered using SQLite ownership', (t) => {
    let s
    const root = dir(t, () => s?.close())
    const p = spawnSync(
      process.execPath,
      [
        '-e',
        `
    const fs=require('node:fs')
    const s=new(require('./desktop/store.cjs').Store)(process.argv[1])
    const id=s.importPDF(Buffer.from('%PDF-critical'),'manuscript').id
    s.save(id,'note','item',{html:'retain'})
    s.patch(id,{deleted:1})
    const remove=fs.rmSync
    const clean=fs.unlinkSync
    fs.rmSync=(f,o)=>{remove(f,o);if(process.argv[2]==='before'&&f===s.file(id))process.kill(process.pid,'SIGKILL')}
    fs.unlinkSync=f=>{if(process.argv[2]==='after'&&f.includes('.pending-purge'))process.kill(process.pid,'SIGKILL');return clean(f)}
    s.purge(id)
    `,
        root,
        cut,
      ],
      { cwd: path.resolve(__dirname, '..') },
    )
    assert(p.signal === 'SIGKILL' || (process.platform === 'win32' && p.status !== 0), p.stderr?.toString())
    s = new Store(root)
    const papers = s.list().papers
    if (cut === 'before') {
      assert.equal(papers.length, 1)
      assert.equal(s.read(papers[0].id).toString(), '%PDF-critical')
      assert.equal(s.records(papers[0].id).note[0].html, 'retain')
    } else assert.equal(papers.length, 0)
    assert.deepEqual(fs.readdirSync(path.join(s.dir, '.pending-purge')), [])
  })
test('an unavailable cleanup directory cannot divert removals into another location', (t) => {
  const { store, ids } = setup(t)
  store.organize(ids, 'trash')
  fs.symlinkSync(dir(t), path.join(store.dir, '.pending-purge'), 'junction')
  assert.throws(() => store.purge(ids))
  assert.equal(store.list().papers.length, 3)
})
