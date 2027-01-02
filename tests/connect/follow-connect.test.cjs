'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const fs = require('node:fs')
const http = require('node:http')
const { tmpdir } = require('node:os')
const { delimiter, join } = require('node:path')
const { create } = require('../../desktop/connect/index.cjs')
const { findAgent } = require('../../desktop/connect/detect.cjs')

function fixture(t) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'pv-bridge-files-'))
  const root = join(dir, 'connections')
  const old = fs.writeFileSync
  const writes = []
  const revoked = []
  let client, fail
  t.mock.method(fs, 'writeFileSync', (file, ...args) => {
    if (typeof file === 'string' && file.startsWith(root) && file.endsWith('.tmp')) {
      assert.deepEqual(args[1], { mode: 0o600, flag: 'wx', flush: true })
      writes.push(file)
      if (fail && file.startsWith(join(root, fail + '.'))) throw Error('Simulated persistence error')
    }
    return old(file, ...args)
  })
  t.mock.method(http, 'createServer', () =>
    Object.assign(new EventEmitter(), {
      listen() {
        this.listening = true
        queueMicrotask(() => this.emit('listening'))
      },
      address: () => ({ port: 41123 }),
      close() {
        this.listening = false
      },
      closeAllConnections() {},
    }),
  )
  const open = () => {
    client?.close()
    client = create({ dir, electron: {}, send() {}, agent: (op) => revoked.push(op) })
    return client.invoke('connect.status')
  }
  t.after(() => {
    client?.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  return {
    root,
    writes,
    revoked,
    open,
    fail: (file) => (fail = file),
    save: (data) => client.invoke('connect.save', data),
    revoke: () => client.invoke('connect.disconnect', { provider: 'agent' }),
  }
}

test('verified copies preserve CLI and guide, but reopen still replaces the lease and revoke persists', async (t) => {
  const { open, save, revoke, root, writes, revoked } = fixture(t)
  await open()
  const status = await save({ agent: true, agentScope: 'selection' })
  assert.equal(status.agent, true)
  assert.equal(writes.length, 4)
  const descriptor = join(root, 'session.json')
  const token = () => JSON.parse(fs.readFileSync(descriptor)).token
  const previous = token()
  writes.length = 0
  assert.equal((await open()).agent, true)
  if (fs.constants.O_NOFOLLOW && process.geteuid) {
    assert.equal(writes.length, 1)
    assert(writes[0].startsWith(descriptor + '.'))
  }
  assert.notEqual(token(), previous)
  writes.length = 0
  await revoke()
  assert.equal(writes.length, 1)
  assert(writes[0].startsWith(join(root, 'providers.json.')))
  assert.equal(fs.existsSync(descriptor), false)
  assert.deepEqual(revoked, ['revokeSelection'])
  assert.equal((await open()).agent, false)
})

test('failed session or settings writes never leave an active token or a new grant', async (t) => {
  const { open, save, revoke, root, fail } = fixture(t)
  await open()
  await save({ agent: true })
  await revoke()
  const file = join(root, 'providers.json')
  const original = fs.readFileSync(file)
  for (const target of ['session.json', 'providers.json']) {
    fail(target)
    await assert.rejects(save({ agent: true }), /persistence error/)
    assert.equal(fs.existsSync(join(root, 'session.json')), false)
    assert.deepEqual(fs.readFileSync(file), original)
    assert.equal((await open()).agent, false)
  }
})

test('changed, hard-linked or non-private copies are replaced and redirected paths block startup', async (t) => {
  const { open, save, root } = fixture(t)
  await open()
  const { cli } = await save({ agent: true })
  const skill = join(root, 'paperviz', 'SKILL.md')
  const original = fs.readFileSync(cli)
  const modified = Buffer.from(original)
  modified[0] ^= 1
  fs.writeFileSync(cli, modified)
  const other = join(root, 'unmanaged.md')
  fs.linkSync(skill, other)
  assert.equal((await open()).agent, true)
  assert.deepEqual(fs.readFileSync(cli), original)
  assert.equal(fs.statSync(other).nlink, 1)
  assert.notEqual(fs.statSync(skill).ino, fs.statSync(other).ino)
  if (process.platform === 'win32') return
  fs.chmodSync(cli, 0o644)
  assert.equal((await open()).agent, true)
  assert.equal(fs.statSync(cli).mode & 0o777, 0o600)
  fs.unlinkSync(skill)
  fs.symlinkSync(other, skill)
  const invalid = await open()
  assert.equal(invalid.agent, false)
  assert.match(invalid.issue, /startup failed/)
  assert.equal(fs.existsSync(join(root, 'session.json')), false)
})

test(
  'a replacement arriving during comparison is not reused',
  { skip: !fs.constants.O_NOFOLLOW || !process.geteuid },
  async (t) => {
    const { open, save, root } = fixture(t)
    await open()
    const { cli } = await save({ agent: true })
    const original = fs.readFileSync(cli)
    const file = fs.statSync(cli)
    const stage = join(root, 'replacement')
    fs.writeFileSync(stage, Buffer.alloc(original.length), { mode: 0o600 })
    const read = fs.readSync
    let swapped = false
    t.mock.method(fs, 'readSync', (fd, ...args) => {
      const size = read(fd, ...args)
      if (!swapped && fs.fstatSync(fd).ino === file.ino) {
        fs.renameSync(stage, cli)
        swapped = true
      }
      return size
    })
    assert.equal((await open()).agent, true)
    assert(swapped)
    assert.deepEqual(fs.readFileSync(cli), original)
  },
)

test('refreshing tool paths observes creation, executable bits and removal immediately', (t) => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'pv-tool-path-'))
  const before = process.env.PATH
  t.after(() => {
    process.env.PATH = before
    fs.rmSync(dir, { recursive: true, force: true })
  })
  process.env.PATH = [dir + '/', dir, '.', process.cwd()].join(delimiter)
  // The host may also have a real DSH Desktop outside the fixture PATH.
  const dsh = require('../../desktop/connect/dsh.cjs')
  const discover = dsh.discover
  t.mock.method(dsh, 'discover', (dirs) => discover(dirs, { apps: [] }))
  const name = 'dsh'
  const file = join(dir, name + (process.platform === 'win32' ? '.exe' : ''))
  const exists = fs.existsSync
  t.mock.method(fs, 'existsSync', (file) => file.startsWith(dir) && exists(file))
  assert.equal(findAgent(name), null)
  fs.writeFileSync(file, 'fixture', { mode: 0o700 })
  assert.equal(findAgent(name), file)
  if (process.platform !== 'win32') {
    fs.chmodSync(file, 0o600)
    assert.equal(findAgent(name), null)
  }
  fs.unlinkSync(file)
  assert.equal(findAgent(name), null)
})
