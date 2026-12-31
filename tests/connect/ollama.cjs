'use strict'
// Opt-in integration check. Uses a temporary Ollama home, model directory, application and port.
// Pulls the public 135M test model. No existing service, private models or API credentials.
const fs = require('node:fs'),
  path = require('node:path'),
  net = require('node:net'),
  os = require('node:os')
const assert = require('node:assert/strict')
const { spawn, execFile } = require('node:child_process')
const { promisify } = require('node:util')
const { setTimeout: sleep } = require('node:timers/promises')
const { findAgent } = require('../../desktop/connect/detect.cjs')
const { create } = require('../../desktop/connect/index.cjs')
const model = 'smollm2:135m'
async function main() {
  if (!process.argv.includes('--download-test-model'))
    throw Error('Requires --download-test-model (about 271 MB).')
  const binary = findAgent('ollama')
  assert(binary, 'Install the official Ollama CLI first.')
  const socket = net.createServer()
  await new Promise((ok) => socket.listen(0, '127.0.0.1', ok))
  const host = '127.0.0.1:' + socket.address().port
  await new Promise((ok) => socket.close(ok))
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-ollama-'))
  const env = {
    HOME: dir,
    CFFIXED_USER_HOME: dir,
    USERPROFILE: dir,
    PATH: '/usr/bin:/bin',
    TMPDIR: dir,
    OLLAMA_MODELS: path.join(dir, 'weights'),
    OLLAMA_HOST: host,
    OLLAMA_NO_CLOUD: '1',
    OLLAMA_KEEP_ALIVE: '0',
    OLLAMA_NUM_PARALLEL: '1',
  }
  const child = spawn(binary, ['serve'], { cwd: dir, env, stdio: ['ignore', 'ignore', 'ignore'] })
  const exit = new Promise((done) => child.once('exit', done))
  const endpoint = 'http://' + host
  const report = {
    recordedAt: new Date().toISOString(),
    provider: 'Ollama',
    requested: model,
    fixture: 'temporary empty model directory',
    deltas: 0,
    answer: '',
  }
  let connection
  try {
    for (let attempt = 0; attempt < 60; attempt++) {
      if (child.exitCode !== null) throw Error('Isolated Ollama exited.')
      try {
        const response = await fetch(endpoint + '/api/version', { signal: AbortSignal.timeout(500) })
        if (response.ok) {
          report.version = (await response.json()).version
          break
        }
      } catch {}
      await sleep(200)
    }
    assert(report.version)
    const ready = Promise.withResolvers()
    connection = create({
      dir,
      electron: {},
      send: (event) => {
        if (event.type === 'error') return ready.reject(new Error(event.text))
        if (event.type === 'delta') {
          report.deltas++
          report.answer += event.text
        }
        if (event.type === 'done') ready.resolve()
      },
    })
    const call = (operation, data = {}) => connection.invoke('connect.' + operation, data)
    const local = { model, base: endpoint + '/v1' }
    const before = await call('models', { provider: 'local', local })
    assert.equal(before.items.length, 0)
    console.log('Empty Ollama', report.version, 'pulling public', model)
    const result = await fetch(endpoint + '/api/pull', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, stream: false }),
      signal: AbortSignal.timeout(540000),
    })
    const pulled = await result.json()
    if (!result.ok || pulled.status !== 'success')
      throw Error(
        'Ollama pull failed ' +
          result.status +
          ' ' +
          String(pulled.error || '')
            .replace(/https?:\S+/g, '[URL]')
            .slice(0, 150),
      )
    const discovered = await call('models', { provider: 'local', local })
    assert.deepEqual(
      discovered.items.map((i) => i.id),
      [model],
    )
    report.discovered = discovered.items[0]
    console.log('Model discovered', report.discovered)
    const config = await call('save', { provider: 'local', local })
    assert(config.ready)
    const start = Date.now()
    await call('ask', {
      id: 'local-qa',
      question: 'Which fruit was used? Answer in one short sentence.',
      context: '[p. 1] The only fruit used in the study was an apple.',
      lang: 'en',
    })
    await Promise.race([
      ready.promise,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Timed out waiting for reply')), 32000).unref(),
      ),
    ])
    assert(report.deltas > 0)
    report.wallMs = Date.now() - start
    report.matchesEvidence = /apple/i.test(report.answer)
    report.revoked = !(await call('disconnect', { provider: 'local' })).ready
    assert(report.revoked)
    report.passed = true
    fs.writeFileSync(
      path.join(__dirname, '../../docs/connect/ollama.json'),
      JSON.stringify(report, null, 2) + '\n',
    )
    console.log(report)
  } finally {
    connection?.close()
    child.kill()
    await Promise.race([exit, sleep(1500)])
    if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL')
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  }
}
main().catch((e) => {
  console.error(e.message.slice(0, 220))
  process.exitCode = 1
})
