'use strict'
// Mac-only executable fixtures. Assert the exact selected paths before any
// connection click. No account, network, inference is used.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { launch } = require('../nightly/fixture.cjs')
async function run() {
  assert.equal(process.platform, 'darwin')
  const root = fs.realpathSync(fs.mkdtempSync(path.resolve('tmp/providers-')))
  const env = { ...process.env }
  const binaries = { workbuddy: 'codebuddy', opencode: 'opencode' }
  const file = path.resolve(__dirname, 'protocol-fixture.cjs')
  fs.writeFileSync(path.join(root, 'package.json'), '{"type":"commonjs"}')
  const trace = path.join(root, 'trace')
  for (const [kind, name] of Object.entries(binaries)) {
    const script = [
      '#!/usr/bin/env node',
      'const fs=require("node:fs"), path=require("node:path")',
      'const root=' + JSON.stringify(root),
      'process.on("uncaughtException",e=>{fs.writeFileSync(path.join(root,"failure"),e.stack);process.exit(1)})',
      'process.env.PV_FIXTURE_TRACE=' + JSON.stringify(trace),
      kind === 'workbuddy' ? "process.env.PV_OAUTH='1'" : '',
      'require(' + JSON.stringify(file) + ')',
    ].join('\n')
    fs.writeFileSync(path.join(root, name), script, { mode: 0o700 })
  }
  process.env.PATH = root + path.delimiter + env.PATH
  process.env.HOME = root
  process.env.CFFIXED_USER_HOME = root
  const home = path.join(root, 'profile')
  const { p, app, api, click, errors } = await launch({ home, lang: 'zh', width: 920, height: 740 })
  try {
    const detected = (await api('connect.status')).installed
    for (const [kind, name] of Object.entries(binaries)) {
      const found = detected[kind + 'Sources'].find((s) => s.id === detected[kind + 'Source'])
      assert.equal(found.file, path.join(root, name))
    }
    await click('设置')
    await click('模型服务')
    for (const [label, kind] of [
      ['WorkBuddy', 'workbuddy'],
      ['OpenCode', 'opencode'],
    ]) {
      await click(label)
      await click(kind === 'opencode' ? '允许本机直连' : '一键连接')
      await p.getByRole('button', { name: '应用选择', exact: true }).waitFor()
      const state = await api('connect.status')
      assert.equal(state.provider, kind)
      assert.equal(state.translation, kind)
      assert.equal(state.model, 'a')
      assert.equal(state.catalog.handshake, true)
      assert.equal(state.lastInference, 0)
      await click('断开')
      await p.getByRole('button', { name: '断开', exact: true }).waitFor({ state: 'detached' })
      assert.equal((await api('connect.status')).routes[kind].ready, false)
      console.log(label, 'fixture discovery, connect, model defaults and disconnect passed')
    }
    const log = fs.readFileSync(trace, 'utf8')
    assert.match(log, /login/)
    assert(!log.includes('"model"'))
    assert.deepEqual(errors, [])
  } catch (e) {
    if (fs.existsSync(path.join(root, 'failure')))
      console.error(fs.readFileSync(path.join(root, 'failure'), 'utf8'))
    console.error((await p.locator('.pa-card').innerText()).slice(-240))
    throw e
  } finally {
    await app.close()
    Object.assign(process.env, env)
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 4 })
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
