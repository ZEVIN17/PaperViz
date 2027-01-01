'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const copy = require('../desktop/library-copy.cjs')
const { Store } = require('../desktop/store.cjs')
const { reconnect } = require('../desktop/library-location.cjs')

function fixture(t, count = 5) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-archive-'))
  const source = new Store(path.join(base, 'source'))
  const folder = path.join(base, 'copies')
  fs.mkdirSync(folder)
  t.after(() => {
    source.close()
    fs.rmSync(base, { recursive: true, force: true })
  })
  const data = { ...copy.destination(source.root, folder), expected: copy.boundSource(source) }
  const backup = (options) => copy.snapshotAsync(source.root, data, options)
  for (let i = 0; i < count; i++) {
    const { id } = source.importPDF(Buffer.from('%PDF-copy-' + i), 'Book ' + i + '.pdf')
    source.save(id, 'note', 'n', { title: 'Review ' + i })
  }
  return { base, source, folder, data, backup }
}

test('async copy drains delayed flushes on failure, never advances unfinished progress and retries cleanly', async (t) => {
  const { folder, backup, source, data } = fixture(t)
  const previous = copy.snapshot(source.root, data)
  const original = source.backup()
  const seen = []
  const pending = []
  const flush = t.mock.method(fs, 'fsync', (file, done) => pending.push({ file, done }))
  const job = backup({ progress: (e) => seen.push(e.done) })
  const failure = assert.rejects(job, /out of space/)
  assert.ok(pending.length >= 2)
  pending[0].done(Error('out of space'))
  await new Promise((resolve) => setImmediate(resolve))
  for (const { file, done } of pending.slice(1)) {
    assert.ok(fs.fstatSync(file).isFile())
    fs.fsyncSync(file)
    done()
  }
  await failure
  flush.mock.restore()
  for (const { file } of pending) assert.throws(() => fs.fstatSync(file), { code: 'EBADF' })
  assert.deepEqual(seen, [0])
  assert.deepEqual(fs.readdirSync(folder), [path.basename(previous.target)])
  const fresh = await backup()
  for (const { target } of [previous, fresh]) {
    const db = reconnect(target, () => {})
    try {
      assert.deepEqual(db.backup(), original)
    } finally {
      db.close()
    }
  }
  assert.deepEqual(source.backup(), original)
})

test('cancel during fsync drains every submitted descriptor and leaves no partial library', async (t) => {
  const { folder, backup, source } = fixture(t, 19)
  const original = source.backup()
  const pending = []
  const seen = []
  let stop = false
  t.mock.method(fs, 'fsync', (file, done) => pending.push({ file, done }))
  const job = backup({
    progress: (e) => seen.push(e.done),
    check() {
      if (stop) throw Error('cancelled')
    },
  })
  assert.ok(pending.length > 0 && pending.length <= 16)
  stop = true
  for (const { file, done } of pending) {
    fs.fsyncSync(file)
    done()
  }
  await assert.rejects(job, /cancelled/)
  assert.deepEqual(seen, [0])
  assert.deepEqual(fs.readdirSync(folder), [])
  for (const { file } of pending) assert.throws(() => fs.fstatSync(file), { code: 'EBADF' })
  assert.deepEqual(source.backup(), original)
})

test('a changed file in an earlier group prevents publication after the remaining groups finish', async (t) => {
  const { folder, backup, source } = fixture(t, 19)
  const original = source.backup()
  const seen = []
  await assert.rejects(
    backup({
      progress({ done }) {
        seen.push(done)
        if (done !== 17) return
        const stage = path.join(folder, fs.readdirSync(folder)[0])
        assert.throws(() => new Store(stage), /Incomplete/)
        const id = Object.keys(original.originals).sort()[0]
        fs.writeFileSync(path.join(stage, 'originals', id + '.pdf'), '%PDF-replaced')
      },
    }),
    /destination changed/,
  )
  assert.deepEqual(
    seen,
    Array.from({ length: 20 }, (_, i) => i),
  )
  assert.deepEqual(fs.readdirSync(folder), [])
  assert.deepEqual(source.backup(), original)
})

test('a partial group closes its files when an original is corrupt before the first flush', async (t) => {
  const { folder, backup, source } = fixture(t)
  const ids = Object.keys(source.backup().originals).sort()
  fs.writeFileSync(source.file(ids.at(-1)), '%PDF-broken')
  const opened = []
  const open = fs.openSync
  t.mock.method(fs, 'openSync', (file, flags, ...args) => {
    const fd = open(file, flags, ...args)
    if (flags === 'r+' && String(file).endsWith('.pdf')) opened.push(fd)
    return fd
  })
  await assert.rejects(backup(), /changed PDF/)
  assert.equal(opened.length, ids.length)
  for (const fd of opened) assert.throws(() => fs.fstatSync(fd), { code: 'EBADF' })
  assert.deepEqual(fs.readdirSync(folder), [])
})

test('a close error cannot leak the rest of the group or publish a copy', async (t) => {
  const { folder, backup } = fixture(t)
  const fds = []
  const fsync = fs.fsync
  const close = fs.closeSync
  t.mock.method(fs, 'fsync', (fd, done) => {
    fds.push(fd)
    return fsync(fd, done)
  })
  let failed = false
  t.mock.method(fs, 'closeSync', (fd) => {
    close(fd)
    if (!failed && fds.includes(fd)) {
      failed = true
      throw Error('close error')
    }
  })
  await assert.rejects(backup(), /close error/)
  assert.ok(fds.length > 1)
  for (const fd of fds) assert.throws(() => fs.fstatSync(fd), { code: 'EBADF' })
  assert.deepEqual(fs.readdirSync(folder), [])
})

test('substituting an in-flight stage cannot publish it or delete an unrelated replacement', async (t) => {
  const { folder, backup, source, base } = fixture(t)
  const original = source.backup()
  const pending = new Set()
  const fsync = fs.fsync
  const close = fs.closeSync
  let stage
  t.mock.method(fs, 'fsync', (file, done) => {
    pending.add(file)
    return fsync(file, done)
  })
  t.mock.method(fs, 'closeSync', (file) => {
    close(file)
    if (!pending.delete(file) || pending.size) return
    // Windows cannot move a folder whose files are still open.
    stage = path.join(folder, fs.readdirSync(folder)[0])
    fs.renameSync(stage, path.join(base, 'moved'))
    fs.mkdirSync(stage)
    fs.writeFileSync(path.join(stage, 'unrelated'), 'keep')
  })
  await assert.rejects(backup(), /destination changed|ENOENT/)
  assert.deepEqual(fs.readdirSync(folder), [path.basename(stage)])
  assert.deepEqual(fs.readdirSync(stage), ['unrelated'])
  assert.equal(fs.readFileSync(path.join(stage, 'unrelated'), 'utf8'), 'keep')
  assert.deepEqual(source.backup(), original)
})

test('synchronous migration releases each PDF before opening the next one', (t) => {
  const { source, data } = fixture(t)
  const open = fs.openSync
  const close = fs.closeSync
  const live = new Set()
  t.mock.method(fs, 'openSync', (file, flags, ...rest) => {
    const pdf = flags === 'r+' && file.endsWith('.pdf')
    if (pdf) assert.equal(live.size, 0)
    const fd = open(file, flags, ...rest)
    if (pdf) live.add(fd)
    return fd
  })
  t.mock.method(fs, 'closeSync', (fd) => {
    close(fd)
    live.delete(fd)
  })
  assert.equal(copy.snapshot(source.root, data).done, 5)
  assert.equal(live.size, 0)
})

for (const operation of ['copyFileSync', 'openSync']) {
  test(
    'descriptor pressure during ' + operation + ' drains the partial batch and retries safely',
    async (t) => {
      const { source, backup } = fixture(t, 17)
      const expected = source.backup()
      const clone = fs.copyFileSync
      const open = fs.openSync
      const copies = new Set()
      const progress = []
      let failed = false
      const pressure = (op) => {
        if (!failed && op === operation && copies.size === 2) {
          failed = true
          throw Object.assign(Error('descriptor limit'), {
            code: op === 'copyFileSync' ? 'EMFILE' : 'ENFILE',
          })
        }
      }
      t.mock.method(fs, 'copyFileSync', (from, to, flags) => {
        pressure('copyFileSync')
        assert.ok(flags & fs.constants.COPYFILE_EXCL)
        assert(!copies.has(to))
        clone(from, to, flags)
        copies.add(to)
      })
      t.mock.method(fs, 'openSync', (file, flags, ...rest) => {
        if (flags === 'r+' && file.endsWith('.pdf')) pressure('openSync')
        return open(file, flags, ...rest)
      })
      const { target } = await backup({ progress: (event) => progress.push(event.done) })
      assert(failed)
      assert.equal(copies.size, 17)
      assert.deepEqual(
        progress,
        Array.from({ length: 18 }, (_, i) => i),
      )
      const db = reconnect(target, () => {})
      try {
        assert.deepEqual(db.backup(), expected)
        assert.deepEqual(source.backup(), expected)
      } finally {
        db.close()
      }
    },
  )
}

test('a substituted pending clone is never reused after descriptor pressure', async (t) => {
  const { backup, folder } = fixture(t)
  const open = fs.openSync
  let count = 0,
    pending
  t.mock.method(fs, 'openSync', (file, flags, ...rest) => {
    if (flags === 'r+' && file.endsWith('.pdf') && ++count === 2) {
      pending = file
      throw Object.assign(Error('descriptor limit'), { code: 'EMFILE' })
    }
    return open(file, flags, ...rest)
  })
  await assert.rejects(
    backup({
      progress({ done }) {
        if (done === 1) fs.writeFileSync(pending, '%PDF-external')
      },
    }),
    /destination changed/,
  )
  assert.equal(count, 2)
  assert.deepEqual(fs.readdirSync(folder), [])
})

test('a new file at the interrupted clone path is never overwritten on retry', async (t) => {
  const { folder, backup } = fixture(t)
  const clone = fs.copyFileSync
  let calls = 0
  let untouched = false
  t.mock.method(fs, 'copyFileSync', (from, to, flags) => {
    assert.ok(flags & fs.constants.COPYFILE_EXCL)
    if (++calls === 2) {
      fs.writeFileSync(to, 'unrelated', { flag: 'wx' })
      throw Object.assign(Error('descriptor limit'), { code: 'EMFILE' })
    }
    try {
      clone(from, to, flags)
    } finally {
      if (calls === 3) untouched = fs.readFileSync(to, 'utf8') === 'unrelated'
    }
  })
  await assert.rejects(backup(), { code: 'EEXIST' })
  assert(untouched)
  assert.deepEqual(fs.readdirSync(folder), [])
})

test('descriptor exhaustion without an open batch fails once and exposes no partial copy', async (t) => {
  const { backup, folder } = fixture(t)
  const clone = t.mock.method(fs, 'copyFileSync', () => {
    throw Object.assign(Error('descriptor limit'), { code: 'EMFILE' })
  })
  await assert.rejects(backup(), { code: 'EMFILE' })
  assert.equal(clone.mock.callCount(), 1)
  assert.deepEqual(fs.readdirSync(folder), [])
})
