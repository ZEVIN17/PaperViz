const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path'),
  fs = require('node:fs'),
  os = require('node:os')
const { spawnSync } = require('node:child_process')
const { Store } = require('../desktop/store.cjs')
const { entries, commit } = require('../desktop/entries.cjs')
const drafts = require('../desktop/connect/agent-drafts.cjs')
const { digest } = require('../desktop/connect/agent-share.cjs')
const write = (paper, adopt) => ({
  kind: 'note',
  id: 'n',
  paper,
  value: { id: 'n', html: 'Old + proposal', stamp: 'new' },
  edit: { expected: 'old', recovery: 'copy', adopt, snapshot: true },
})
function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-atomic-agent-'))
  const s = new Store(home)
  const source = s.importPDF(Buffer.from('%PDF-one'), 'source').id
  const target = s.importPDF(Buffer.from('%PDF-two'), 'target').id
  s.save(target, 'note', 'n', { stamp: 'old', html: 'Old' })
  const quote = 'A complete sentence from p. 1.'
  s.index(source, 1, { body: quote, blocks: [] })
  drafts.propose(
    s.db,
    { paper: source, body: 'proposal', text: quote, page: 1 },
    { paper: source, page: 1, quote, hash: digest(quote) },
  )
  const [d] = drafts.listDrafts(s.db, source)
  const data = write(target, d)
  t.after(() => {
    if (s.db.isOpen) s.close()
    fs.rmSync(home, { recursive: true, force: true })
  })
  return { s, home, source, target, data, d }
}
for (const after of [false, true]) {
  test(
    'termination ' + (after ? 'after' : 'before') + ' commit keeps the proposal in exactly one place',
    { skip: process.platform === 'win32' },
    (t) => {
      const { s, home, source, target, data } = fixture(t)
      s.close()
      const child = spawnSync(
        process.execPath,
        [
          '-e',
          `
     const {Store}=require('./desktop/store.cjs')
     const {commit}=require('./desktop/entries.cjs')
     const store=new Store(process.argv[1])
     const kill=()=>process.kill(process.pid,'SIGKILL')
     if(!${after}){
       store.db.function('stop_here',kill)
       store.db.exec("CREATE TEMP TRIGGER interrupt AFTER INSERT ON records WHEN new.kind='note' BEGIN SELECT stop_here(); END")
     }
     commit(store,JSON.parse(process.argv[2]))
     kill()
   `,
          home,
          JSON.stringify(data),
        ],
        { cwd: path.resolve(__dirname, '..') },
      )
      assert.equal(child.signal, 'SIGKILL', String(child.stderr))
      const b = new Store(home)
      try {
        assert.equal(entries(b.db, target, 'note', 'n').html, after ? 'Old + proposal' : 'Old')
        const queue = drafts.listDrafts(b.db, source)
        assert.equal(queue.length, after ? 0 : 1)
        if (!after) assert.equal(queue[0].source.page, 1)
        assert.equal(b.records(target).revision?.length || 0, after ? 1 : 0)
        if (after) assert.throws(() => commit(b, data), /note changed/)
      } finally {
        b.close()
      }
    },
  )
}
test('source and destination are checked at commit even if the review was valid a moment ago', (t) => {
  const { s, data, source, target } = fixture(t)
  s.index(source, 1, { body: 'Different page', blocks: [] })
  assert.throws(() => commit(s, data), /source changed/)
  assert.equal(entries(s.db, target, 'note', 'n').html, 'Old')
  assert.equal(drafts.listDrafts(s.db, source)[0].stale, true)
  s.patch(target, { deleted: 1234 })
  assert.throws(() => commit(s, data), /note changed/)
  assert.equal(drafts.listDrafts(s.db, source).length, 1)
})
test('failure to update the provisional note keeps the prior body, original draft and quotation', (t) => {
  const { s, data, source, target } = fixture(t)
  s.db.exec(
    "CREATE TRIGGER failed BEFORE INSERT ON records WHEN new.kind='note' BEGIN SELECT RAISE(ABORT,'full'); END",
  )
  assert.throws(() => commit(s, data), /full/)
  assert.equal(entries(s.db, target, 'note', 'n').html, 'Old')
  assert.equal(drafts.listDrafts(s.db, source)[0].source.page, 1)
  assert.equal(s.records(target).revision, undefined)
})
