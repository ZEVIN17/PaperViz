'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const http = require('node:http')
const { once } = require('node:events')
const { spawn } = require('node:child_process')
const readline = require('node:readline')
const { Store } = require('../../desktop/store.cjs')
const { create, createAgent } = require('../../desktop/connect/index.cjs')
const { configure, defaults } = require('../../desktop/connect/ai.cjs')
const { createZotero } = require('../../desktop/connect/zotero.cjs')
const { call } = require('../../desktop/connect/cli.cjs')
function harness(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-agent-'))
  const store = new Store(path.join(dir, 'library'))
  const paper = store.importPDF(Buffer.from('%PDF-1.4 test fixture'), 'Research.pdf', {
    title: 'A bilingual reading test',
    author: 'PaperViz',
  })
  store.index(paper.id, 1, { body: 'In the combined condition, accuracy increased by eight points.' })
  const events = [],
    opened = [],
    picked = []
  const electron = {
    dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [picked.shift()] }) },
    shell: { openExternal: async (url) => opened.push(url) },
  }
  const agent = createAgent({ db: store.db, open: (...args) => opened.push(args) })
  const client = create({ dir, electron, send: (event) => events.push(event), agent })
  const invoke = (op, data) => client.invoke('connect.' + op, data)
  t.after(() => {
    client.close()
    store.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  return { dir, paper: paper.id, store, events, picked, opened, invoke, client }
}

test('versioned bridge, installed CLI and MCP roundtrip with scoped read, verification, draft and navigation', async (t) => {
  const { dir, invoke, store, paper, opened } = harness(t)
  assert.equal((await invoke('status')).agent, false)
  const { command, cli } = await invoke('save', { agent: true, agentScope: 'library' })
  const { json, toml, skill } = await invoke('setup')
  assert.equal(JSON.parse(json).mcpServers.paperviz.command, command)
  assert.match(toml, /mcp_servers.paperviz/)
  assert.equal(fs.existsSync(path.join(skill, 'SKILL.md')), true)
  const root = path.dirname(cli)
  const ask = (op, data) => call(op, data, root)
  assert.equal((await invoke('test', { provider: 'agent' })).ok, true)
  const child = spawn(command, [cli, 'mcp'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })
  t.after(() => child.kill())
  const stream = readline.createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  let id = 0
  async function rpc(method, params = {}) {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) + '\n')
    return JSON.parse((await stream.next()).value).result
  }
  assert.equal((await rpc('initialize', { protocolVersion: '2025-06-18' })).protocolVersion, '2025-06-18')
  assert.equal((await rpc('tools/list')).tools.length, 5)
  const result = await rpc('tools/call', { name: 'paperviz_search', arguments: { q: 'reading' } })
  assert.equal(JSON.parse(result.content[0].text)[0].id, paper)
  const commandLine = spawn(command, [cli, 'search', JSON.stringify({ q: 'PaperViz' })])
  let line = ''
  commandLine.stdout.on('data', (chunk) => {
    line += chunk
  })
  await once(commandLine, 'exit')
  assert.equal(JSON.parse(line)[0].id, paper)
  await assert.rejects(() => ask('selection'), /No shared selection/)
  store.set('selection', {
    paper,
    page: 1,
    text: 'eight points',
    before: 'by',
    after: '.',
    private: 'never share',
  })
  const selected = await ask('selection')
  assert.equal(selected.text, 'eight points')
  assert.equal(selected.private, undefined)
  assert.equal((await ask('verify', { paper, page: 1, text: 'by  eight points' })).matched, true)
  assert.equal((await ask('verify', { paper, page: 1, text: 'nine points' })).matched, false)
  await assert.rejects(() => ask('verify', { paper, page: 2, text: 'eight points' }), /indexed/)
  await ask('draft', { paper, body: 'This needs review.' })
  assert.equal(store.records(paper).drafts[0].body, 'This needs review.')
  assert.equal(store.records(paper).note, undefined)
  await ask('open', { paper, page: 1, text: 'eight points' })
  assert.deepEqual(opened, [[paper, 1, 'eight points']])
  store.patch(paper, { deleted: Date.now() })
  await assert.rejects(() => ask('selection'))
  assert.deepEqual(await ask('search'), [])
  const { port, token } = JSON.parse(fs.readFileSync(path.join(root, 'session.json')))
  const url = 'http://127.0.0.1:' + port + '/v1'
  const denied = async (headers) =>
    assert.equal(
      (
        await fetch(url, {
          method: 'POST',
          body: '{}',
          headers: { 'Content-Type': 'application/json', ...headers },
        })
      ).status,
      403,
    )
  await denied({})
  await denied({ Authorization: 'Bearer ' + token, Origin: 'https://example.org' })
  await assert.rejects(() => ask('revokeSelection'))
  await invoke('disconnect', { provider: 'agent' })
  assert.equal(store.get('selection'), undefined)
  await assert.rejects(() => ask('search'))
  assert.equal(fs.existsSync(path.join(root, 'session.json')), false)
  await assert.rejects(() => fetch(url))
})

test('vault merge preserves handwritten areas, handles Chinese names and images, rejects conflicts and links', async (t) => {
  const { dir, invoke, picked, opened, paper } = harness(t)
  const vault = path.join(dir, '读书笔记')
  fs.mkdirSync(vault)
  const file = path.join(vault, '主题 #1.md')
  fs.writeFileSync(file, 'My own words.\n')
  picked.push(vault, file)
  await invoke('vault')
  assert.equal((await invoke('note')).note, '主题 #1.md')
  const data = { paper, id: 'quote-1', title: '标题', page: 8, text: 'the gate (alone)', body: 'My take.' }
  const snap = await invoke('preview', data)
  assert.match(snap.after, /My own words/)
  assert.match(snap.patch, /paperviz:\/\/open\/.+page=8&text=the%20gate%20%28alone%29/)
  await invoke('write', snap)
  assert.equal((await invoke('preview', data)).changed, false)
  const stale = await invoke('preview', { ...data, body: 'new words' })
  fs.appendFileSync(file, 'Additional text.\n')
  await assert.rejects(() => invoke('write', stale), /External edit/)
  const current = await invoke('preview', { ...data, body: 'Updated words.' })
  await invoke('write', current)
  const after = fs.readFileSync(file, 'utf8')
  assert.match(after, /Additional text/)
  assert.match(after, /Updated words/)
  assert.doesNotMatch(after, /My take/)
  await invoke('obsidian', current)
  assert.match(opened[0], /^obsidian:\/\/open\?path=.+%231\.md$/)
  fs.writeFileSync(file, after.replace('Updated words.', 'External edit.'))
  await assert.rejects(() => invoke('preview', data), /External edit/)
  await assert.rejects(() => invoke('preview', { ...data, note: '../outside.md' }), /Markdown/)
  await assert.rejects(() => invoke('preview', { ...data, note: '.obsidian/x.md' }), /Markdown/)
  if (process.platform !== 'win32') {
    fs.symlinkSync(dir, path.join(vault, 'escape'))
    await assert.rejects(() => invoke('preview', { ...data, note: 'escape/file.md' }), /Markdown/)
  }
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRz0AAAAASUVORK5CYII='
  const image = { ...data, note: '项目/结果.md', body: '![图表](data:image/png;base64,' + png + ')' }
  const plan = await invoke('preview', image)
  assert.match(plan.after, /PaperViz-assets/)
  await invoke('write', plan)
  assert.equal(fs.readFileSync(path.join(vault, '项目', plan.attachments[0])).toString('base64'), png)
  assert.equal((await invoke('write', await invoke('preview', image))).changed, false)
  await invoke('disconnect', { provider: 'vault' })
  await assert.rejects(() => invoke('preview', data), /Choose a notes folder/)
})

test('local compatible streaming handles UTF-8, token usage, disconnect, stop, model discovery and translation', async (t) => {
  const server = http.createServer(async (req, res) => {
    if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: 'test-model' }] }))
    let body = ''
    for await (const chunk of req) body += chunk
    assert.equal(req.url, '/v1/chat/completions')
    const opts = JSON.parse(body)
    assert.equal(opts.model, 'test-model')
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const bytes = Buffer.from('data: {"choices":[{"delta":{"content":"你好"}}]}\n\n')
    res.write(bytes.subarray(0, -10))
    res.write(bytes.subarray(-10))
    if (body.includes('stop-me')) return
    if (body.includes('disconnect-me')) return res.end()
    res.end('data: {"usage":{"total_tokens":19},"choices":[]}\n\ndata: [DONE]\n\n')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  const { invoke, events } = harness(t)
  const local = { base: 'http://127.0.0.1:' + server.address().port + '/v1', model: 'test-model' }
  await invoke('save', { provider: 'local', translation: 'local', local })
  assert.equal((await invoke('test', { provider: 'local' })).detail, 'test-model')
  assert.equal(await invoke('translate', { id: 'tr', text: 'Hello', lang: 'zh' }), '你好')
  await invoke('ask', { id: 'q1', question: 'Hello', context: 'An excerpt.' })
  async function until(id, type) {
    for (let i = 0; i < 200; i++) {
      const event = events.find((e) => e.id === id && e.type === type)
      if (event) return event
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    assert.fail('Missing event ' + type + JSON.stringify(events))
  }
  await until('q1', 'done')
  assert.equal((await until('q1', 'usage')).usage.totalTokens, 19)
  assert.equal((await until('q1', 'delta')).text, '你好')
  await invoke('ask', { id: 'q2', question: 'stop-me' })
  await until('q2', 'delta')
  assert.equal(await invoke('stop', { id: 'q2' }), true)
  assert.equal((await until('q2', 'error')).cancelled, true)
  await invoke('ask', { id: 'q3', question: 'disconnect-me' })
  assert.match((await until('q3', 'error')).text, /Incomplete/)
  await assert.rejects(() => invoke('save', { local: { base: 'http://example.org' } }), /loopback/)
  await assert.rejects(() => invoke('save', { api: { base: 'http://example.org' } }), /HTTPS/)
  await assert.rejects(() => invoke('save', { api: { key: 'dummy' } }), /Secure key/)
  await assert.rejects(
    () => invoke('ask', { provider: 'codex', id: 'q4', question: 'Blocked' }),
    /Allow Codex/,
  )
})

test('an API endpoint change never forwards old credentials', () => {
  const storage = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from('mock:' + s) }
  const next = configure(defaults, { api: { key: 'dummy' } }, storage)
  assert.ok(next.api.secret)
  assert.equal(
    configure(next, { api: { base: 'https://other.example/v1' } }, storage).api.secret,
    undefined,
  )
  assert.throws(
    () => configure(next, { api: { base: 'https://user:pass@other.example/v1' } }, storage),
    /credentials/,
  )
})
test('Zotero local connection diagnoses disabled access and rejects invalid IDs before the GET', async () => {
  let count = 0
  const z = createZotero({
    request: async (url, opt) => {
      assert.equal(opt.method, 'GET')
      assert.equal(opt.redirect, 'error')
      assert.equal(url, 'http://127.0.0.1:23119/api/')
      count++
      return new Response('', { status: 403 })
    },
  })
  await assert.rejects(() => z.test(), /Advanced/)
  await assert.rejects(() => z.attachment({ key: '../../notes' }), /Invalid Zotero/)
  assert.equal(count, 1)
})
