'use strict'
// Only interrupts an app-server child started by this test process.
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { spawnSync } = require('node:child_process')
const { setTimeout: sleep } = require('node:timers/promises')
const assert = require('node:assert/strict')
const { create } = require('../../desktop/connect/index.cjs')
function serverPid() {
  const r = spawnSync('pgrep', ['-x', '-P', String(process.pid), 'codex'], { encoding: 'utf8' })
  const pids = (r.stdout || '').trim().split(/\s+/).filter(Boolean).map(Number)
  assert.equal(pids.length, 1, 'Expected a single codex child of this test')
  return pids[0]
}
async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-connection-test-'))
  const results = {
    recordedAt: new Date().toISOString(),
    type: 'account/read only',
    dropped: false,
    reconnected: false,
    closed: false,
  }
  const c = create({ electron: {}, dir, send: () => {} })
  const check = async () =>
    assert.equal((await c.invoke('connect.test', { provider: 'codex' })).detail, 'Codex · chatgpt')
  try {
    await check()
    const pid = serverPid()
    process.kill(pid, 'SIGTERM')
    await sleep(950)
    results.dropped = true
    await check()
    const replacement = serverPid()
    assert.notEqual(replacement, pid)
    results.reconnected = true
    await c.invoke('connect.disconnect', { provider: 'codex' })
    await sleep(950)
    assert.throws(serverPid)
    results.closed = true
    fs.writeFileSync(
      path.join(__dirname, '../../docs/connect/reconnect.json'),
      JSON.stringify(results, null, 2) + '\n',
    )
    console.log(results)
  } finally {
    c.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
main().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
