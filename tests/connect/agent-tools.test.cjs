'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { spawn } = require('node:child_process')
const { once } = require('node:events')
const { Store } = require('../../desktop/store.cjs')
const { create, createAgent } = require('../../desktop/connect/index.cjs')
const { call } = require('../../desktop/connect/cli.cjs')
const { listDrafts } = require('../../desktop/connect/agent-drafts.cjs')
test('installed CLI and MCP share one revocable scope and a verified, retry-safe review queue', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pv-agent-install-'))
  const store = new Store(join(dir, 'library'))
  const events = []
  const send = (e) => events.push(e)
  const open = () =>
    create({ store, dir, electron: { safeStorage: {} }, send, agent: createAgent({ db: store.db, send }) })
  const paper = store.importPDF(Buffer.from('%PDF-fixture'), 'Test title.pdf').id
  const other = store.importPDF(Buffer.from('%PDF-another'), 'Other paper.pdf').id
  const text = '改变条件后，准确率增加。'
  const clip = { paper, page: 2, text }
  store.index(paper, 2, { body: 'Private prefix. ' + text + ' Private suffix.', blocks: [] })
  let client = open()
  t.after(() => {
    client.close()
    store.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const invoke = (op, data) => client.invoke('connect.' + op, data)
  const share = await invoke('share', clip)
  assert.equal((await invoke('status')).agentScope, 'selection')
  const { cli, command, skill } = await invoke('setup')
  const root = join(dir, 'connections')
  const host = (op, data) => call(op, data, root)
  const spawnCli = async (op, input) => {
    const child = spawn(command, [cli, op, ...(op === 'mcp' ? [] : ['--stdin'])], {
      env: { HOME: dir, ELECTRON_RUN_AS_NODE: '1' },
      cwd: dir,
      stdio: 'pipe',
    })
    let output = '',
      err = ''
    child.stdout.on('data', (chunk) => (output += chunk))
    child.stderr.on('data', (chunk) => (err += chunk))
    const exit = once(child, 'close')
    child.stdin.end(input)
    const [code] = await exit
    return { code, output, err }
  }
  const rpc = async (name, args = {}) => {
    const message = {
      jsonrpc: '2.0',
      id: 8,
      method: name ? 'tools/call' : 'tools/list',
      params: name ? { name: 'paperviz_' + name, arguments: args } : {},
    }
    const { code, output } = await spawnCli('mcp', JSON.stringify(message) + '\n')
    assert.equal(code, 0)
    const { result } = JSON.parse(output)
    return result
  }
  assert.match(readFileSync(join(process.cwd(), 'integrations/paperviz/SKILL.md'), 'utf8'), /requestId/)
  const status = await invoke('save', { agent: true })
  assert.equal(status.agentScope, 'selection')
  assert(!JSON.stringify(status).includes(text))
  assert(!readFileSync(join(root, 'providers.json'), 'utf8').includes(text))
  assert.match(readFileSync(join(skill, 'SKILL.md'), 'utf8'), /selection-only mode/)
  const tools = (await rpc()).tools
  assert.equal(tools.length, 5)
  assert.deepEqual(tools.find((r) => r.name === 'paperviz_draft').inputSchema.required, ['paper', 'body'])
  assert.equal((await host('search')).length, 1)
  assert.equal((await host('selection')).before, '')
  await assert.rejects(host('shareContext', { id: share.id, enabled: true }))
  await invoke('shareContext', { id: share.id, enabled: true })
  assert.match(JSON.parse((await rpc('selection')).content[0].text).before, /Private prefix/)
  await invoke('shareContext', { id: share.id, enabled: false })
  assert.equal((await host('selection')).after, '')
  assert.equal(JSON.parse((await rpc('verify', clip)).content[0].text).matched, true)
  const payload = { ...clip, body: '独立的解释。', requestId: 'retry-001' }
  const first = await spawnCli('draft', JSON.stringify(payload))
  assert.equal(first.code, 0)
  const second = JSON.parse((await rpc('draft', payload)).content[0].text)
  assert.equal(second.draft, JSON.parse(first.output).draft)
  assert.equal(listDrafts(store.db, paper).length, 1)
  assert.equal(events.filter((e) => e.type === 'agent-draft').length, 1)
  const bad = await spawnCli('draft', 'broken {"title":"must-stay-private"}')
  assert.equal(bad.code, 1)
  assert(!bad.err.includes('private'))
  assert((await rpc('draft', { ...payload, text: 'Private prefix.' })).isError)
  await invoke('save', { agentScope: 'library' })
  assert.equal((await host('search')).length, 2)
  await invoke('save', { agentScope: 'selection' })
  store.patch(paper, { deleted: 1 })
  client.changed('patch', { id: paper, patch: { deleted: 1 } })
  store.patch(paper, { deleted: 0 })
  await assert.rejects(host('selection'))
  await invoke('share', clip)
  const trash = (ids) => {
    store.organize(ids, 'trash')
    client.changed('organize', { ids, action: 'trash' })
    store.organize(ids, 'restore')
  }
  trash([other])
  assert.equal((await host('selection')).text, text)
  trash([other, paper])
  await assert.rejects(host('selection'))
  await invoke('share', clip)
  client.close()
  client = open()
  assert.equal((await invoke('status')).agentScope, 'selection')
  assert.deepEqual(await host('search'), [])
  await assert.rejects(host('selection'))
  await invoke('share', clip)
  await invoke('disconnect', { provider: 'agent' })
  assert.equal(await invoke('selectionStatus'), null)
  await assert.rejects(host('selection'))
})

test('upgrade keeps an active v1 scope but defaults to least access for disabled and unrecognized settings', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pv-agent-upgrade-'))
  const root = join(dir, 'connections')
  const store = new Store(join(dir, 'library'))
  const paper = store.importPDF(Buffer.from('%PDF-upgrade'), 'Private title.pdf').id
  store.index(paper, 1, { body: 'Previous selection.', blocks: [] })
  mkdirSync(root)
  t.after(() => {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  })
  for (const [saved, expected] of [
    [{ agent: true }, 'library'],
    [{ agent: false }, 'selection'],
    [{ agent: true, agentScope: 'unrecognized' }, 'selection'],
  ]) {
    store.set('selection', { paper, page: 1, text: 'Previous selection.' })
    writeFileSync(join(root, 'providers.json'), JSON.stringify(saved))
    const client = create({
      store,
      dir,
      electron: {},
      send: () => {},
      agent: createAgent({ db: store.db }),
    })
    try {
      const status = await client.invoke('connect.status')
      assert.equal(status.agentScope, expected)
      assert.equal(status.agent, saved.agent)
      if (!saved.agent) await client.invoke('connect.save', { agent: true })
      assert.equal(store.get('selection'), undefined)
      await assert.rejects(call('selection', {}, root))
      assert.equal((await call('search', {}, root)).length, expected === 'library' ? 1 : 0)
    } finally {
      client.close()
    }
  }
})
