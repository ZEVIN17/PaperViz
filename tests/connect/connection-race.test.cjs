'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { setTimeout: pause } = require('node:timers/promises')

function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'pv-agent-race-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
test('pending external agent startup cannot resurrect a disconnected model or override a newer address', async (t) => {
  const dir = folder(t)
  const bridgeModule = require('../../desktop/connect/agent.cjs')
  const file = require.resolve('../../desktop/connect/index.cjs')
  delete require.cache[file]
  const started = Promise.withResolvers(),
    proceed = Promise.withResolvers()
  let live = false
  t.mock.method(bridgeModule, 'bridge', () => ({
    start: async () => {
      started.resolve()
      await proceed.promise
      live = true
    },
    close: () => {
      live = false
    },
    active: () => live,
    setup: () => ({}),
  }))
  const { create } = require(file)
  const app = create({ dir, electron: {}, send: () => {} })
  t.after(() => {
    app.close()
    delete require.cache[file]
  })
  const base = 'http://127.0.0.1:21101/v1'
  await app.invoke('connect.save', { linked: true, provider: 'local', local: { model: 'old' } })
  const stale = app.invoke('connect.save', { agent: true })
  await started.promise
  await app.invoke('connect.disconnect', { provider: 'codex' })
  await app.invoke('connect.save', { local: { base, model: 'new' } })
  proceed.resolve()
  await assert.rejects(stale, /cancel|changed/i)
  const current = await app.invoke('connect.status')
  assert.equal(current.linked, false)
  assert.equal(current.agent, false)
  assert.deepEqual(current.local, { base, model: 'new' })
  assert.equal(JSON.parse(readFileSync(join(dir, 'connections/providers.json'))).linked, false)
})

test('revocation before a delayed listen never publishes a bridge token', async (t) => {
  const dir = folder(t)
  const { bridge } = require('../../desktop/connect/agent.cjs')
  const writes = []
  const client = bridge(
    dir,
    async () => ({ version: 1 }),
    (path, data) => {
      writes.push(path)
      writeFileSync(path, data)
    },
  )
  t.after(() => client.close())
  const start = client.start(() => false)
  const controller = new AbortController()
  try {
    await assert.rejects(
      Promise.race([
        start,
        pause(1500, 0, { signal: controller.signal }).then(() => assert.fail('startup never settled')),
      ]),
      /cancel/i,
    )
  } finally {
    controller.abort()
  }
  assert.equal(client.active(), false)
  assert.equal(writes.length, 0)
  assert(!existsSync(join(dir, 'session.json')))
})
