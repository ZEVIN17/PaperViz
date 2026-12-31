'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { create } = require('../../desktop/connect/index.cjs')
const { call } = require('../../desktop/connect/cli.cjs')
function fixture(t) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'pv-reset-')))
  const root = path.join(dir, 'connections')
  const vault = path.join(dir, '资料')
  fs.mkdirSync(vault)
  const config = path.join(root, 'providers.json')
  const state = path.join(root, 'session.json')
  const clients = []
  const open = () => {
    const electron = {
      safeStorage: {
        isEncryptionAvailable: () => true,
        encryptString: (value) => Buffer.from('mock:' + value),
      },
      dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [vault] }) },
    }
    const client = create({
      dir,
      electron,
      send: () => {},
      agent: async (op) => (op === 'ping' ? { version: 1 } : []),
    })
    clients.push(client)
    return client
  }
  t.after(() => {
    for (const c of clients) c.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  return { root, vault, state, config, open }
}
test('a reopened library rotates bridge credentials and respects a later revocation', async (t) => {
  const { root, vault, config, state, open } = fixture(t)
  const first = open()
  const options = {
    agent: true,
    linked: true,
    provider: 'local',
    translation: 'api',
    api: { base: 'https://api.example.org/v1', model: 'my-model', key: 'synthetic-test-only' },
    local: { base: 'http://127.0.0.1:11434/v1', model: 'test:7b' },
  }
  await first.invoke('connect.vault')
  const initial = await first.invoke('connect.save', options)
  const prior = JSON.parse(fs.readFileSync(state, 'utf8'))
  assert.equal(initial.vault, vault)
  assert.equal(initial.api.hasKey, true)
  assert.equal(initial.api.secret, undefined)
  assert.doesNotMatch(fs.readFileSync(config, 'utf8'), /synthetic-test-only/)
  if (process.platform !== 'win32') assert.equal(fs.statSync(state).mode & 0o777, 0o600)
  first.close()
  assert(!fs.existsSync(state))
  const again = open()
  const restored = await again.invoke('connect.status')
  assert.deepEqual(restored, initial)
  const current = JSON.parse(fs.readFileSync(state, 'utf8'))
  assert.notEqual(current.token, prior.token)
  const old = await fetch('http://127.0.0.1:' + current.port + '/v1', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + prior.token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ op: 'ping' }),
  })
  assert.equal(old.status, 403)
  assert.equal((await call('ping', {}, root)).version, 1)
  for (const provider of ['agent', 'codex', 'api', 'local', 'vault'])
    await again.invoke('connect.disconnect', { provider })
  again.close()
  const after = await open().invoke('connect.status')
  assert(
    !after.agent &&
      !after.linked &&
      !after.api.hasKey &&
      !after.vault &&
      !after.local.model &&
      !fs.existsSync(state),
  )
})
test('an unreadable configuration is isolated and backed up before the next successful save', async (t) => {
  const { root, config, open } = fixture(t)
  fs.mkdirSync(root)
  fs.writeFileSync(config, '{"invalid":')
  const c = open()
  const state = await c.invoke('connect.status')
  assert.match(state.issue, /unreadable/)
  assert.equal(state.agent, false)
  const saved = await c.invoke('connect.save', { provider: 'api' })
  assert.equal(saved.provider, 'api')
  assert.equal(fs.readdirSync(root).filter((name) => name.endsWith('.bak')).length, 1)
})
test('a vault preview ticket cannot be replayed after revocation or against a replacement file', async (t) => {
  const { vault, open } = fixture(t)
  const c = open()
  const invoke = (op, data) => c.invoke('connect.' + op, data)
  await invoke('vault')
  const options = { paper: 'abc', id: 'n', title: '实验', body: '我的结论', page: 2 }
  const plan = await invoke('preview', options)
  await invoke('disconnect', { provider: 'vault' })
  await assert.rejects(() => invoke('write', { ticket: plan.ticket }))
  await invoke('vault')
  const ticket = await invoke('preview', options)
  fs.writeFileSync(path.join(vault, ticket.note), 'External writer')
  await assert.rejects(() => invoke('write', { ticket: ticket.ticket }))
  const next = await invoke('preview', options)
  await invoke('write', next)
  await assert.rejects(() => invoke('write', next))
  const text = fs.readFileSync(path.join(vault, ticket.note), 'utf8')
  assert.match(text, /External writer/)
  assert.match(text, /我的结论/)
})
