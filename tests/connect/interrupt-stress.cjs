'use strict'
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const http = require('node:http')
const { once } = require('node:events')
const { setTimeout: sleep } = require('node:timers/promises')
const { withReader, installed, artifact } = require('./dev.cjs')
const report = {
  recordedAt: new Date().toISOString(),
  build: installed ? 'macOS DMG' : 'development',
  stream: 'Loopback HTTP, split UTF-8, no EOF, real Electron main and renderer IPC.',
  attempts: 120,
  passed: false,
}
withReader(async ({ p, api, app, dmg }) => {
  report.dmg = dmg
  report.runtime = await app.evaluate(() => ({
    electron: process.versions.electron,
    node: process.versions.node,
  }))
  const closed = new Set()
  const server = http.createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const opts = JSON.parse(body)
    const id = JSON.parse(opts.messages.at(-1).content).question
    res.on('close', () => closed.add(id))
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const buf = Buffer.from('data: {"choices":[{"delta":{"content":"你好"}}]}\n\n')
    const i = buf.indexOf('你') + 1
    res.write(buf.subarray(0, i))
    await sleep(1)
    res.write(buf.subarray(i))
    if (id.startsWith('finish-')) res.write('data: [DONE]\n\n')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const local = { model: 'test', base: 'http://127.0.0.1:' + server.address().port + '/v1' }
    await api('connect.save', { provider: 'local', local })
    const events = await p.evaluate(
      async ({ attempts, local }) => {
        const events = [],
          waits = new Map()
        const off = window.pv.watch((e) => {
          const slot = waits.get(e.id)
          if (!slot) return
          if (e.type === 'delta') {
            slot.text += e.text
            slot.start = performance.now()
            if (slot.mode === 'stop') window.pv.call('connect.stop', { id: e.id })
            if (slot.mode === 'disconnect') window.pv.call('connect.disconnect', { provider: 'local' })
          } else if (['done', 'error'].includes(e.type)) {
            events.push({
              type: e.type,
              mode: slot.mode,
              delay: performance.now() - slot.start,
              cancelled: e.cancelled,
              text: slot.text,
            })
            slot.resolve()
          }
        })
        for (let n = 0; n < attempts; n++) {
          const mode = ['stop', 'disconnect', 'finish'][n % 3]
          const id = mode + '-' + n
          if (n % 3 === 0 || n % 3 === 2) await window.pv.call('connect.save', { provider: 'local', local })
          const slot = { ...Promise.withResolvers(), mode, text: '' }
          waits.set(id, slot)
          const timeout = setTimeout(() => slot.reject(new Error('No terminal event for ' + id)), 2000)
          await window.pv.call('connect.ask', { id, question: id })
          await slot.promise
          clearTimeout(timeout)
        }
        off()
        return events
      },
      { attempts: report.attempts, local },
    )
    for (let i = 0; i < 120 && closed.size < report.attempts; i++) await sleep(10)
    report.closedOnServer = closed.size
    report.terminalEvents = events.length
    report.outcomes = Object.fromEntries(
      ['stop', 'disconnect', 'finish'].map((mode) => [
        mode,
        events.filter(
          (e) =>
            e.mode === mode &&
            e.text === '你好' &&
            (mode === 'finish' ? e.type === 'done' : e.type === 'error' && e.cancelled),
        ).length,
      ]),
    )
    const ms = events
      .filter((e) => e.mode !== 'finish')
      .map((e) => e.delay)
      .sort((a, b) => a - b)
    report.stopAndDisconnectMs = {
      median: ms[Math.floor(ms.length / 2)],
      p95: ms[Math.floor(ms.length * 0.95)],
      max: ms.at(-1),
    }
    assert.deepEqual(report.outcomes, { stop: 40, disconnect: 40, finish: 40 })
    assert.equal(events.length, report.attempts)
    assert.equal(closed.size, report.attempts)
    report.passed = true
  } finally {
    server.close()
    server.closeAllConnections()
  }
})
  .catch((e) => {
    console.error(e.message)
    process.exitCode = 1
  })
  .finally(() => {
    console.log(report)
    fs.writeFileSync(
      path.join(__dirname, '../../docs/connect', artifact('interrupt-stress.json')),
      JSON.stringify(report, null, 2) + '\n',
    )
  })
