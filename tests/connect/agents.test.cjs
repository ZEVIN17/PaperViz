'use strict'
const test = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const assert = require('node:assert/strict')
const cp = require('node:child_process')
const { setTimeout: pause } = require('node:timers/promises')
const detector = require('../../desktop/connect/detect.cjs')
function fixture(t, extraEnv = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-acp-'))
  const log = path.join(dir, 'trace')
  const env = { PV_FIXTURE_TRACE: log, ...extraEnv }
  const spawn = cp.spawn
  const children = []
  t.mock.method(detector, 'executable', () => process.execPath)
  t.mock.method(cp, 'spawn', (bin, args, opts) => {
    assert(!opts.shell)
    const child = spawn(bin, [path.join(__dirname, 'protocol-fixture.cjs'), ...args], opts)
    const closed = new Promise((resolve) => child.once('close', resolve))
    children.push({ child, closed })
    return child
  })
  t.mock.method(cp, 'execFile', (_bin, args, _opts, cb) => {
    assert.deepEqual(args, ['auth', 'status', '--json'])
    cb(null, '{"loggedIn":true}')
  })
  const file = require.resolve('../../desktop/connect/agents.cjs')
  delete require.cache[file]
  const { runAgent } = require(file)
  t.after(async () => {
    delete require.cache[file]
    for (const { child } of children) if (child.exitCode === null && !child.killed) child.kill()
    await Promise.all(children.map(({ closed }) => closed))
    await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 5 })
  })
  const rows = () =>
    fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse) : []
  const events = []
  const start = (kind, opts) => runAgent(kind, dir, { signal: AbortSignal.timeout(6000), ...opts }, env)
  const job = (text, extra) => ({ text, emit: (e) => events.push(e), instructions: 'read', ...extra })
  return { start, rows, job, events }
}
test('ACP menus, explicit setting changes, isolated sessions and refusal of permission and file requests', async (t) => {
  const { start, rows, job, events } = fixture(t)
  const result = await start('dsh', { model: 'b' })
  assert.equal(result.items.length, 2)
  assert(result.items[1].default)
  assert.deepEqual(result.items[0].effort, [])
  assert.deepEqual(result.items[1].effort, ['standard', 'extended'])
  const answer = await start('agy', { model: 'b', effort: 'extended', job: job('ordinary question') })
  assert.equal(answer.text, 'Only text')
  assert.equal(events.at(-1).usage.totalTokens, 12)
  assert.deepEqual(rows(), ['closed', { model: 'b', effort: 'extended' }, 'denied', 'closed'])
})
test('stale models, obsolete reasoning levels and image requests fail before the prompt', async (t) => {
  const { start, rows, job } = fixture(t)
  await assert.rejects(start('dsh', { model: 'wrong', job: job('hello') }), /settings changed/)
  await assert.rejects(start('dsh', { effort: 'wrong', job: job('hello') }), /settings changed/)
  await assert.rejects(
    start('dsh', { job: job('hello', { image: 'data:image/png;base64,YQ==' }) }),
    /vision model/,
  )
  assert.deepEqual(rows(), ['closed', 'closed', 'closed'])
})
test('an unapproved tool event cancels the request, and loss of stdio permits a clean reconnect', async (t) => {
  const { start, rows, job } = fixture(t)
  await assert.rejects(start('agy', { job: job('tool') }), /refused/)
  await assert.rejects(start('agy', { job: job('disconnect') }), /Disconnected/)
  assert.equal((await start('agy', { job: job('resume') })).text, 'Only text')
  assert(rows().includes('cancelled'))
})
test('ACP interrupt is delivered before teardown and emits no later response', async (t) => {
  const { start, rows, job } = fixture(t)
  const c = new AbortController()
  const pending = start('dsh', {
    signal: c.signal,
    job: job('wait', {
      emit: (e) => {
        if (e.type === 'delta') c.abort()
      },
    }),
  })
  await assert.rejects(pending, { name: 'AbortError' })
  for (let i = 0; i < 20 && !rows().includes('cancelled'); i++) await pause(10)
  assert(rows().includes('cancelled'))
})
test('Claude control handshake, capability list, refusal, single output and usage', async (t) => {
  const { start, rows, job, events } = fixture(t)
  const info = await start('claude', {})
  assert.equal(info.items[0].vision, null)
  assert.equal(info.items[0].effort.length, 2)
  const result = await start('claude', { model: 'alias', effort: 'extended', job: job('question') })
  assert.equal(result.text, 'Closed loop')
  assert.deepEqual(rows(), ['denied'])
  assert.equal(events.filter((e) => e.type === 'delta').length, 1)
  assert.equal(events.at(-1).usage.totalTokens, 3)
})
test('scientific translation distinguishes unit symbols and words and keeps captions consistent', () => {
  const { format } = require('../../desktop/connect/ai.cjs')
  const text = '⟦PV1⟧ Figure 9b. A delay of 12 seconds.\n⟦PV2⟧ Fig. 9b shows 7.20 ms and 32 °C.'
  const glossary = 'session → 会话'
  const zh = format({ text, glossary, lang: 'zh' }, true)
  const en = format({ text: '图 9b 中的延迟为 12 秒。', lang: 'en' }, true)
  for (const sample of [zh, en]) {
    assert.match(sample.instructions, /unit abbreviations, symbols/)
    assert.match(sample.instructions, /Never convert units/)
    assert.match(sample.instructions, /Translate fully spelled-out unit names/)
    assert.match(sample.instructions, /both captions and prose/)
    assert.match(sample.instructions, /letter suffix and subfigure/)
    assert.doesNotMatch(sample.instructions, /numerical tokens, units, citations/)
    assert(sample.ephemeral)
  }
  assert.match(zh.instructions, /seconds as 秒/)
  assert.match(zh.instructions, /图 1 and 表 1/)
  assert.match(en.instructions, /秒 as seconds/)
  assert.match(en.instructions, /Fig\. 1 and Table 1/)
  assert.deepEqual(JSON.parse(zh.text), { source: text, glossary })
})
test('changed routes reject stale reader requests before any paper enters the transport', async (t) => {
  const { createAI, defaults } = require('../../desktop/connect/ai.cjs')
  const cfg = { ...defaults, provider: 'local', local: { base: 'http://127.0.0.1:31111/v1', model: 'new' } }
  const fetch = t.mock.method(global, 'fetch', async () => {
    throw Error('No transport should start')
  })
  const ai = createAI({ electron: {}, config: () => cfg, send: () => {} })
  for (const expected of [
    { provider: 'api', model: 'new', effort: '', base: cfg.local.base },
    { provider: 'local', model: 'old', effort: '', base: cfg.local.base },
    { provider: 'local', model: 'new', effort: '', base: 'http://127.0.0.1:31112/v1' },
    { provider: 'local', model: 'new', effort: 'unknown', base: cfg.local.base },
  ])
    assert.throws(() => ai.start({ id: 'x', expected, question: 'synthetic' }), /provider changed/)
  await assert.rejects(ai.usage(), /Allow Codex/)
  assert.equal(fetch.mock.callCount(), 0)
  ai.disconnect()
})
test('model discovery uses the selected Ollama model on a custom loopback port and preserves unknowns', async (t) => {
  const { createAI, defaults } = require('../../desktop/connect/ai.cjs')
  const cfg = {
    ...defaults,
    provider: 'local',
    local: { base: 'http://127.0.0.1:33333/v1', model: 'test-b' },
  }
  const fetch = t.mock.method(global, 'fetch', async (url, opts) => {
    if (String(url).endsWith('/models'))
      return Response.json({
        data: [
          { id: 'test-a', owned_by: 'library' },
          { id: 'test-b', owned_by: 'library' },
        ],
      })
    assert.equal(String(url), 'http://127.0.0.1:33333/api/show')
    assert.deepEqual(JSON.parse(opts.body), { model: 'test-b' })
    return Response.json({ capabilities: ['completion', 'vision'] })
  })
  const ai = createAI({ electron: {}, config: () => cfg, send: () => {} })
  const info = await ai.models('local')
  assert.equal(info.items[0].vision, null)
  assert.equal(info.items[1].vision, true)
  assert.deepEqual(info.items[1].effort, [])
  assert.equal(fetch.mock.callCount(), 2)
  ai.disconnect()
})

test('Google ACP handles authentication without collecting a password', async (t) => {
  const { start } = fixture(t, { PV_NEEDS_LOGIN: '1' })
  await assert.rejects(start('agy', {}), /Sign in with agy/)
})
test('Google ACP respects the negotiated image transport and thinking option', async (t) => {
  const { start, job } = fixture(t)
  const menu = await start('agy', {})
  assert(menu.handshake && menu.acceptsImages && !menu.verified)
  assert.deepEqual(menu.items[0].effort, ['standard', 'extended'])
  assert.equal(
    (await start('agy', { job: job('Describe', { image: 'data:image/png;base64,YQ==' }) })).text,
    'Only text',
  )
})
test('personal Google sign-in requires explicit setup and no prompt', async (t) => {
  const { start, rows, job } = fixture(t, { PV_OAUTH: '1' })
  await assert.rejects(start('agy', {}), /Sign in/)
  await assert.rejects(start('agy', { login: true, job: job('do not send') }), /Sign in/)
  assert.deepEqual(rows(), [])
  assert((await start('agy', { login: true })).handshake)
  assert.deepEqual(rows(), ['login', 'closed'])
})

for (const kind of ['workbuddy', 'opencode'])
  test(kind + ' uses a separate ACP profile, rejects tools and streams only text', async (t) => {
    const { start, rows, job } = fixture(t)
    const menu = await start(kind, { model: 'b' })
    assert.equal(menu.handshake, true)
    assert.equal(menu.verified, false)
    assert(menu.items[1].default)
    assert.equal(
      (await start(kind, { model: 'b', effort: 'standard', job: job('question') })).text,
      'Only text',
    )
    assert(rows().includes('denied'))
    await assert.rejects(start(kind, { job: job('tool') }), /refused/)
    await assert.rejects(start(kind, { job: job('stale'), model: 'z' }), /settings changed/)
  })
test('a WorkBuddy sign-in needs an explicit click and an advertised external method', async (t) => {
  const { start, rows, job } = fixture(t, { PV_OAUTH: '1' })
  await assert.rejects(start('workbuddy', { login: true, job: job('question') }), /Sign in/)
  await assert.rejects(start('workbuddy', {}), /Sign in/)
  assert(!rows().includes('login'))
  await start('workbuddy', { login: true })
  assert.equal(rows().filter((v) => v === 'login').length, 1)
})
