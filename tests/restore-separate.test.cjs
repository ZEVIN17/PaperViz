'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { spawnSync } = require('node:child_process')
const { DatabaseSync } = require('node:sqlite')
const { Store, hash, incomplete } = require('../desktop/store.cjs')
const { planLibrary, planRecovery, reconnect } = require('../desktop/library-location.cjs')

function fixture(t) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'pv-recover-'))
  const parent = join(dir, 'recovered')
  fs.mkdirSync(parent)
  const target = join(parent, 'new')
  const source = new Store(join(dir, 'live'))
  const { id } = source.importPDF(Buffer.from('%PDF-live'), 'live')
  source.save(id, 'note', 'n', { html: 'kept' })
  const old = source.backup()
  t.after(() => {
    try {
      assert.deepEqual(source.backup(), old)
    } finally {
      source.close()
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
  return { dir, source, target, parent }
}

function backup(n = 96, last = 0) {
  const originals = {}
  const rows = { papers: [], settings: [], records: [], pages: [], drafts: [] }
  for (let i = 0; i < n; i++) {
    const bytes = Buffer.from(('%PDF-synthetic-' + i).padEnd(i === n - 1 ? last : 0, 'x'))
    const id = hash(bytes)
    originals[id] = bytes.toString('base64')
    rows.papers.push({
      id,
      title: 'Study ' + i,
      author: '',
      subtitle: '',
      deleted: 0,
      metadata: '{}',
      updated: i,
    })
    rows.pages.push({ paper: id, num: 1, body: 'Page ' + i, layout: '{"blocks":[]}' })
    rows.records.push({
      paper: id,
      kind: 'note',
      id: 'n',
      value: JSON.stringify({ html: 'Note ' + i }),
      updated: i,
    })
    rows.drafts.push({ id: 'draft' + i, paper: id, body: 'draft ' + i, created: i })
  }
  return { format: 'paperviz/1', originals, rows }
}
function readback(target, pack) {
  const db = reconnect(target, () => {})
  try {
    // SQLite returns rows with null prototypes. Compare the actual wire format.
    assert.deepEqual(JSON.parse(db.jsonBackup()), pack)
  } finally {
    db.close()
  }
}
function temporary(parent) {
  const name = fs.readdirSync(parent).find((x) => x.startsWith('.paperviz-copy-'))
  assert(name)
  return join(parent, name)
}

test('only separate native recovery uses bounded flushes, decodes once and re-hashes each disk original', async (t) => {
  const { source, target, parent } = fixture(t)
  const pack = backup(96, 128 * 1024)
  const commit = planRecovery(source, target, pack)
  assert.deepEqual(fs.readdirSync(parent), [])
  let live = 0,
    peak = 0,
    decodes = 0,
    reads = 0
  const from = Buffer.from,
    flush = fs.fsync,
    read = Store.prototype.read
  t.mock.method(Buffer, 'from', function (...args) {
    if (args[1] === 'base64') decodes++
    return from(...args)
  })
  t.mock.method(fs, 'fsync', (fd, done) => {
    peak = Math.max(peak, ++live)
    flush(fd, (e) => {
      live--
      done(e)
    })
  })
  t.mock.method(Store.prototype, 'read', function (id) {
    reads++
    return read.call(this, id)
  })
  const task = commit()
  assert(task instanceof Promise)
  assert(!fs.existsSync(target))
  assert.throws(() => new Store(temporary(parent)), /Incomplete/)
  assert.equal(await task, 'restored')
  assert.deepEqual({ decodes, reads, peak, live }, { decodes: 96, reads: 96, peak: 4, live: 0 })
  t.mock.restoreAll()
  assert.deepEqual(fs.readdirSync(parent), ['new'])
  assert(!fs.existsSync(join(target, incomplete)))
  readback(target, pack)
})

test('ordinary merge, planLibrary and small, large or mixed separate backups remain synchronous', (t) => {
  const { dir, source, parent } = fixture(t)
  const small = backup(1)
  const merge = new Store(join(dir, 'separate-merge'))
  try {
    assert.equal(merge.restoreReport(small).imported, 1)
    assert.equal(merge.restore(small, {}, new Map()), 0)
    const invalid = backup(1)
    const key = invalid.rows.papers[0].id
    invalid.originals[key] = ''
    assert.throws(() => merge.restore(invalid, {}, new Map([[key, { source: '' }]])), /modified PDF/)
  } finally {
    merge.close()
  }
  const cases = [backup(1), backup(1, 256 * 1024), backup(96, 128 * 1024 + 1), backup()]
  for (const [i, pack] of cases.entries()) {
    const target = join(parent, 'sync' + i)
    const plan =
      i === 3 ? planLibrary(source, target, { restore: pack }) : planRecovery(source, target, pack)
    assert.equal(plan(), 'restored')
    readback(target, pack)
  }
})

test('a rejected flush drains its siblings and closes every fd before cleanup', async (t) => {
  const { source, parent, target } = fixture(t)
  const fds = []
  let finished = 0
  const flush = fs.fsync
  t.mock.method(fs, 'fsync', (fd, done) => {
    fds.push(fd)
    if (fds.length === 2) return done(Error('failed flush'))
    flush(fd, (e) => {
      finished++
      done(e)
    })
  })
  await assert.rejects(planRecovery(source, target, backup())(), /failed flush/)
  assert.equal(finished, 3)
  for (const fd of fds) assert.throws(() => fs.fstatSync(fd), { code: 'EBADF' })
  assert.deepEqual(fs.readdirSync(parent), [])
})

test('an exhausted descriptor budget drains the current group and retries the untouched file serially', async (t) => {
  const { source, parent, target } = fixture(t)
  const pack = backup()
  const open = fs.openSync
  let attempts = 0
  t.mock.method(fs, 'openSync', function (path, flags, ...args) {
    if (flags === 'wx' && String(path).endsWith('.pdf') && ++attempts === 3)
      throw Object.assign(Error('low fd'), { code: 'EMFILE' })
    return open(path, flags, ...args)
  })
  assert.equal(await planRecovery(source, target, pack)(), 'restored')
  assert.equal(attempts, 97)
  assert.deepEqual(fs.readdirSync(parent), ['new'])
  readback(target, pack)
})

test('input mutation, changed bytes, marker loss and invalid metadata never publish a partial library', async (t) => {
  const { source, target, parent } = fixture(t)
  for (const kind of ['input', 'disk', 'marker', 'editedMarker', 'metadata', 'corrupt', 'occupied']) {
    const pack = backup()
    const key = pack.rows.papers[0].id
    const task = planRecovery(source, target, pack)()
    const temp = temporary(parent)
    if (kind === 'input') pack.originals[key] = ''
    if (kind === 'disk') {
      const file = join(temp, 'originals', key + '.pdf')
      const bytes = fs.readFileSync(file)
      bytes[bytes.length - 1] ^= 1
      fs.writeFileSync(file, bytes)
    }
    if (kind === 'marker') fs.unlinkSync(join(temp, incomplete))
    if (kind === 'editedMarker') fs.writeFileSync(join(temp, incomplete), 'edited')
    if (kind === 'metadata') pack.rows.papers[2].metadata = '!'
    if (kind === 'corrupt') pack.originals[pack.rows.papers[6].id] = ''
    if (kind === 'occupied')
      fs.writeFileSync(join(temp, 'originals', pack.rows.papers[5].id + '.pdf'), 'unrelated')
    await assert.rejects(task)
    assert.deepEqual(fs.readdirSync(parent), [])
  }
})
test('an external write to settings during flush prevents publication', async (t) => {
  const { source, target, parent } = fixture(t)
  const task = planRecovery(source, target, backup())()
  const other = new DatabaseSync(join(temporary(parent), 'library.sqlite'))
  try {
    other.prepare('INSERT INTO settings(key, value) VALUES (?, ?)').run('prefs', '{}')
  } finally {
    other.close()
  }
  await assert.rejects(task, /changed/)
  assert.deepEqual(fs.readdirSync(parent), [])
})
test('conflicting targets and replaced staging directories are never published or cleaned as ours', async (t) => {
  const { dir, source, target, parent } = fixture(t)
  let task = planRecovery(source, target, backup())()
  fs.mkdirSync(target)
  await assert.rejects(task, /folder/)
  assert.deepEqual(fs.readdirSync(target), [])
  fs.rmdirSync(target)
  const plan = planRecovery(source, target, backup())
  fs.renameSync(parent, join(dir, 'prior'))
  fs.mkdirSync(parent)
  assert.throws(plan, /folder/)
  assert.deepEqual(fs.readdirSync(parent), [])
  task = planRecovery(source, target, backup())()
  const temp = temporary(parent)
  const replace = () => {
    fs.renameSync(temp, join(dir, 'old'))
    fs.mkdirSync(temp)
    fs.writeFileSync(join(temp, 'keep'), 'keep')
  }
  if (process.platform === 'win32') {
    // Windows locks the staging directory while SQLite is open. Replace it
    // immediately after close, before the last ownership check and publication.
    const close = Store.prototype.close
    t.mock.method(Store.prototype, 'close', function () {
      close.call(this)
      if (this.root === temp) replace()
    })
  } else {
    replace()
  }
  await assert.rejects(task)
  assert(fs.existsSync(join(dir, 'old', 'library.sqlite')))
  assert.equal(fs.readFileSync(join(temp, 'keep'), 'utf8'), 'keep')
  assert(!fs.existsSync(target))
})
test('an interrupted child leaves only a marked temporary library', (t) => {
  const { dir, source, target, parent } = fixture(t)
  const file = join(dir, 'input.json')
  fs.writeFileSync(file, JSON.stringify(backup()))
  const code = `
    const fs=require('node:fs')
    const {planRecovery}=require(process.argv[1])
    const commit=planRecovery({root:process.argv[2]},process.argv[3],JSON.parse(fs.readFileSync(process.argv[4])))
    const flush=fs.fsync
    fs.fsync=(fd,cb)=>flush(fd,()=>process.exit(73))
    commit().catch(()=>process.exit(1))
  `
  const child = spawnSync(
    process.execPath,
    ['-e', code, require.resolve('../desktop/library-location.cjs'), source.root, target, file],
    { timeout: 15000 },
  )
  assert.equal(child.status, 73)
  assert(!fs.existsSync(target))
  const temp = temporary(parent)
  assert.throws(() => new Store(temp), /Incomplete/)
  assert.throws(() => reconnect(temp, () => {}), /folder/)
})
