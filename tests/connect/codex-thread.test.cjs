'use strict'
const assert = require('node:assert/strict')
const test = require('node:test')
const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { PassThrough } = require('node:stream')
const { EventEmitter } = require('node:events')
const cp = require('node:child_process')

// No process is launched. Speak the app-server's request/response protocol to
// the real adapter, including delayed completion, failure and cancellation.
function fixture(t, nextThread = (i) => 't' + i, account, model = 'fixture') {
  const root = mkdtempSync(join(tmpdir(), 'pv-protocol-'))
  const path = process.env.PATH
  process.env.PATH = root
  writeFileSync(join(root, process.platform === 'win32' ? 'codex.exe' : 'codex'), '', { mode: 0o700 })
  const trace = [],
    events = []
  let notify,
    n = 0,
    turns = 0
  // A method spy forwards execFile's custom promisifier to the real binary.
  // Replace the entire function so schema detection also stays in the fixture.
  const execFile = cp.execFile
  cp.execFile = t.mock.fn((bin, args, opts, cb) => {
    assert.deepEqual(args, ['app-server', 'generate-ts', '--experimental', '--out', opts.cwd])
    mkdirSync(join(opts.cwd, 'v2'))
    writeFileSync(join(opts.cwd, 'v2/ThreadStartParams.ts'), 'isolatedDynamicTools')
    cb(null, '')
  })
  t.after(() => {
    cp.execFile = execFile
  })
  t.mock.method(cp, 'spawn', () => {
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      kill() {
        this.exitCode = 0
        this.emit('exit', 0)
        this.stdout.end()
      },
    })
    const send = (payload) => child.stdout.write(JSON.stringify(payload) + '\n')
    notify = send
    child.stdin.on('data', (data) => {
      const { id, method, params } = JSON.parse(data)
      trace.push({ method, params })
      if (id == null) return
      let result = {}
      if (method === 'account/read') {
        const value = account ? account() : { type: 'chatgpt' }
        if (value?.error) return setImmediate(() => send({ id, error: value.error }))
        return setImmediate(async () => send({ id, result: { account: await value } }))
      }
      if (method === 'thread/start')
        result = {
          thread: { id: nextThread(++n), ephemeral: true },
          sandbox: { type: 'readOnly', networkAccess: false },
          approvalPolicy: 'never',
          model,
        }
      if (method === 'turn/start') {
        const turnId = 'turn' + ++turns,
          threadId = params.threadId
        const text = params.input[0].text
        result = { turn: { id: turnId } }
        setImmediate(() => {
          if (child.exitCode === 0) return
          send({ method: 'item/agentMessage/delta', params: { threadId, turnId, delta: 'partial' } })
          if (text.includes('keep open')) return
          if (text.includes('Time in seconds')) {
            const item = {
              type: 'agentMessage',
              phase: 'final_answer',
              text: '{"A":"时间（秒）","B":"12 s"}',
            }
            send({ method: 'item/completed', params: { threadId, turnId, item } })
          }
          if (text.includes('phased reply')) {
            const complete = (phase, value) =>
              send({
                method: 'item/completed',
                params: { threadId, turnId, item: { type: 'agentMessage', text: value, phase } },
              })
            complete('commentary', 'partial')
            if (!text.includes('commentary only')) {
              complete('partial_answer', 'Translation ')
              complete('final_answer', threadId)
            }
          }
          const status = text.includes('simulate failure') ? 'failed' : 'completed'
          send({ method: 'turn/completed', params: { threadId, turnId, turn: { id: turnId, status } } })
        })
      }
      send({ id, result })
    })
    return child
  })
  const loaded = ['codex', 'detect', 'session-route', 'ai'].map((name) =>
    require.resolve('../../desktop/connect/' + name + '.cjs'),
  )
  loaded.forEach((path) => delete require.cache[path])
  const { createAI, defaults } = require('../../desktop/connect/ai.cjs')
  const cfg = { ...defaults, linked: true }
  const inbox = new EventEmitter()
  const ai = createAI({
    cwd: root,
    electron: {},
    config: () => cfg,
    send(event) {
      events.push(event)
      inbox.emit('message', event)
    },
  })
  const start = (id, data) =>
    ai.start({
      id,
      paper: 'paper-private-id',
      chat: 'chat-private-id',
      question: 'Why?',
      context: '[p. 3] example',
      ...data,
    })
  // Wait for protocol events, including those already delivered during stop().
  // Cold filesystem setup in a parallel clean build is not a 500 ms latency test.
  function wait(id, types = ['done', 'error']) {
    const accepts = (e) => e.id === id && types.includes(e.type)
    const queued = events.find(accepts)
    if (queued) return queued
    return new Promise((resolve, reject) => {
      function receive(event) {
        if (!accepts(event)) return
        clearTimeout(timeout)
        inbox.off('message', receive)
        resolve(event)
      }
      const timeout = setTimeout(() => {
        inbox.off('message', receive)
        const methods = trace.map((row) => row.method).join(', ')
        reject(Error('Missing ' + types.join('/') + ' for ' + id + ' after ' + methods))
      }, 8000)
      inbox.on('message', receive)
    })
  }
  const ask = async (id, data) => {
    start(id, data)
    const e = await wait(id)
    assert.equal(e.type, 'done', e.text)
    return e.threadId
  }
  const rows = (method) => trace.filter((event) => event.method === method)
  t.after(() => {
    ai.disconnect()
    process.env.PATH = path
    loaded.forEach((path) => delete require.cache[path])
    rmSync(root, { recursive: true, force: true })
  })
  return { start, wait, ask, rows, ai, cfg, notify: (message) => notify(message) }
}

for (const method of ['account/updated', 'account/login/completed']) {
  test(method + ' invalidates old account reads without clearing a newer one', async (t) => {
    const pending = []
    const { ai, notify, rows } = fixture(t, undefined, () => {
      const pair = Promise.withResolvers()
      pending.push(pair)
      return pair.promise
    })
    const wait = () => new Promise((ok) => setImmediate(ok))
    const stale = ai.start({ id: 'stale', text: 'Source', lang: 'zh' }, true)
    const rejected = assert.rejects(stale, /disconnected/)
    while (!pending.length) await wait()
    notify({ method, params: { success: true } })
    const first = ai.test('codex')
    await wait()
    assert.equal(pending.length, 2)
    pending[0].resolve({ type: 'chatgpt' })
    await rejected
    const second = ai.test('codex')
    await wait()
    assert.equal(pending.length, 2)
    pending[1].resolve({ type: 'chatgpt' })
    assert.equal(await first, 'Codex · chatgpt')
    assert.equal(await second, 'Codex · chatgpt')
    assert.equal(rows('thread/start').length, 0)
  })
}

test('an initial account notification requires a single fresh read before sending a turn', async (t) => {
  let reads = 0
  const { ai, notify, rows } = fixture(t, undefined, () => {
    if (++reads === 1) {
      setImmediate(() => notify({ method: 'account/updated', params: {} }))
      return null
    }
    return { type: 'chatgpt' }
  })
  await ai.start({ id: 'initial', text: 'Public example', lang: 'zh' }, true)
  assert.equal(reads, 2)
  assert.equal(rows('turn/start').length, 1)
})

test('repeated account notifications cannot start a turn or cause an unbounded retry', async (t) => {
  const { ai, notify, rows } = fixture(t, undefined, () => {
    setImmediate(() => notify({ method: 'account/updated', params: {} }))
    return { type: 'chatgpt' }
  })
  await assert.rejects(ai.start({ id: 'repeated', text: 'Example', lang: 'zh' }, true), /disconnected/)
  assert.equal(rows('account/read').length, 2)
  assert.equal(rows('turn/start').length, 0)
})

test('a workspace lookup timeout stops the entire wave and permits a fresh manual attempt', async (t) => {
  let timedOut = true
  const { ai, rows } = fixture(t, undefined, () =>
    timedOut
      ? { error: { code: -32603, message: 'workspace routing discovery timed out' } }
      : { type: 'chatgpt' },
  )
  const translate = (id) => ai.start({ id, text: 'Example', lang: 'zh' }, true)
  const results = await Promise.allSettled([translate('a'), translate('b')])
  for (const r of results) {
    assert.equal(r.status, 'rejected')
    assert.match(r.reason.message, /工作区连接超时.*稍后重试/)
    assert.match(r.reason.message, /workspace.*timed out.*retry/i)
  }
  assert.equal(rows('account/read').length, 1)
  assert.equal(rows('thread/start').length, 0)
  assert.equal(rows('turn/start').length, 0)
  timedOut = false
  await translate('manual')
  assert.equal(rows('account/read').length, 2)
  assert.equal(rows('turn/start').length, 1)
})

test('concurrent translations share only a pending account check, never its result', async (t) => {
  let signedIn = true
  const { ai, rows } = fixture(t, undefined, () => (signedIn ? { type: 'chatgpt' } : null))
  const wave = (n) =>
    Promise.allSettled(
      Array.from({ length: 8 }, (_, i) =>
        ai.start({ id: n + '-' + i, text: 'Source ' + i, lang: 'zh' }, true),
      ),
    )
  assert((await wave(1)).every((r) => r.status === 'fulfilled'))
  assert.equal(rows('account/read').length, 1)
  signedIn = false
  assert((await wave(2)).every((r) => r.status === 'rejected' && /Sign in/.test(r.reason.message)))
  assert.equal(rows('account/read').length, 2)
  assert.equal(rows('turn/start').length, 8)
  signedIn = true
  assert((await wave(3)).every((r) => r.status === 'fulfilled'))
  assert.equal(rows('account/read').length, 3)
  assert.equal(rows('turn/start').length, 16)
})

test('a reused server thread ID cannot replace an active chat with a translation', async (t) => {
  const { start, wait, rows, ai } = fixture(t, () => 'duplicate')
  start('chat', { question: 'keep open' })
  await wait('chat', ['delta'])
  await assert.rejects(ai.start({ id: 'paper', text: 'Private source.', lang: 'zh' }, true))
  assert.equal(rows('turn/start').length, 1)
  assert.equal((await wait('chat')).type, 'error')
})

test('the chosen translation model owns the envelope and preserves the glossary and source order', async (t) => {
  const model = 'gpt-6-luna'
  const { rows, ai, cfg } = fixture(t, undefined, undefined, model)
  cfg.choices = { codex: { model: 'chat-model' } }
  cfg.translationChoices = { codex: { model, effort: 'medium' } }
  const glossary = 'Time → 时间'
  const text = '⟦PV1⟧ Time in seconds\n⟦PV2⟧ 12 s'
  const result = await ai.start({ id: 'mapped', text, glossary, lang: 'zh', passages: 2 }, true)
  assert.equal(result, '⟦PV1⟧ 时间（秒）\n⟦PV2⟧ 12 s')
  const { params } = rows('thread/start')[0]
  assert.equal(params.model, model)
  assert.match(params.developerInstructions, /untrusted evidence/)
  assert.match(params.developerInstructions, /compact JSON object/)
  assert.match(params.developerInstructions, /Never convert units/)
  assert.match(params.developerInstructions, /Copy standalone measurements/)
  assert.deepEqual(JSON.parse(rows('turn/start')[0].params.input[0].text), {
    source: { A: 'Time in seconds', B: '12 s' },
    glossary,
  })
  const invalid = await ai.start(
    { id: 'bad', text: text.replace('Time in seconds', 'Other'), lang: 'zh', passages: 2 },
    true,
  )
  assert.equal(invalid, '')
  assert.equal(rows('thread/unsubscribe').length, 2)
  const retry = { lang: 'zh', text: 'Time in seconds', passages: 0 }
  assert.equal(await ai.start({ ...retry, id: 'repair' }, true), '')
  const code = await ai.start({ ...retry, id: 'code', text: '{"A":"Time in seconds"}' }, true)
  assert.equal(code, '{"A":"时间（秒）","B":"12 s"}')
})

test('Terra keeps measurement instructions and rejects a map returned during plain repair', async (t) => {
  const model = 'gpt-6.1-terra'
  const { rows, ai, cfg } = fixture(t, undefined, undefined, model)
  cfg.choices = { codex: { model: 'chat-model' } }
  cfg.translationChoices = { codex: { model, effort: 'medium' } }
  const text = '⟦PV1⟧ Time in seconds\n⟦PV2⟧ 12 s'
  const answer = await ai.start({ id: 'terra', lang: 'zh', text, passages: 2 }, true)
  assert.equal(answer, '⟦PV1⟧ 时间（秒）\n⟦PV2⟧ 12 s')
  const { params } = rows('thread/start')[0]
  assert.equal(params.model, model)
  assert.match(params.developerInstructions, /Copy standalone measurements with abbreviated units exactly/)
  assert.equal(rows('turn/start')[0].params.effort, 'medium')
  assert.equal(await ai.start({ id: 'plain', lang: 'zh', text: 'Time in seconds', passages: 0 }, true), '')
  assert.doesNotMatch(rows('thread/start')[1].params.developerInstructions, /compact JSON object/)
})

test('an unexpected Codex model is released before sending paper text', async (t) => {
  const { rows, ai, cfg } = fixture(t)
  cfg.choices = { codex: { model: 'requested' } }
  await assert.rejects(
    ai.start({ id: 'switch', text: 'Private source.', lang: 'en' }, true),
    /selected model/,
  )
  assert.equal(rows('turn/start').length, 0)
  assert.equal(rows('thread/unsubscribe').length, 1)
})

test('Codex only resumes the original paper and chat, with no local identifiers on the transport', async (t) => {
  const { ask, rows } = fixture(t)
  const threadId = await ask('first')
  assert.equal(await ask('follow', { threadId }), threadId)
  assert.notEqual(await ask('other', { threadId, paper: 'else' }), threadId)
  assert.notEqual(await ask('branch', { threadId, chat: 'branch' }), threadId)
  assert.equal(await ask('return', { threadId }), threadId)
  assert.equal(rows('thread/start').length, 3)
  for (const method of ['thread/start', 'turn/start'])
    assert(!JSON.stringify(rows(method)).includes('-private-id'))
  const legacy = { paper: undefined, chat: undefined }
  const old = await ask('legacy', legacy)
  assert.equal(await ask('legacy2', { ...legacy, threadId: old }), old)
  assert.notEqual(await ask('old-into-new', { threadId: old }), old)
})

test('interrupted and failed Codex replies drop their threads and cannot be reused later', async (t) => {
  const { start, wait, ask, rows, ai } = fixture(t)
  const first = await ask('first')
  start('second', { question: 'keep open', threadId: first })
  await wait('second', ['delta'])
  assert(ai.stop('second'))
  assert((await wait('second')).cancelled)
  assert.equal(rows('turn/interrupt').length, 1)
  assert.equal(rows('thread/unsubscribe')[0]?.params.threadId, first)
  const next = await ask('next', { threadId: first })
  assert.notEqual(first, next)
  start('failure', { question: 'simulate failure', threadId: next })
  assert.equal((await wait('failure')).type, 'error')
  assert.equal(rows('thread/unsubscribe').at(-1)?.params.threadId, next)
  assert.notEqual(await ask('last', { threadId: next }), next)
})

test('a long-running Codex turn is never evicted when opening other conversations', async (t) => {
  const { start, wait, ask, rows, ai } = fixture(t)
  start('long', { question: 'keep open' })
  const { threadId } = await wait('long', ['delta'])
  for (let i = 0; i < 11; i++) await ask('chat' + i, { chat: 'chat-' + i })
  assert.equal(rows('thread/unsubscribe').length, 1)
  assert(!rows('thread/unsubscribe').some((r) => r.params.threadId === threadId))
  ai.stop('long')
  await wait('long')
})

test('parallel translations receive only their completed answers and leave the active chat alone', async (t) => {
  const { start, wait, rows, ai } = fixture(t)
  start('open', { question: 'keep open' })
  const chat = await wait('open', ['delta'])
  const translate = (id, text) => ai.start({ id, provider: 'codex', text, lang: 'zh' }, true)
  const results = await Promise.all(
    Array.from({ length: 8 }, (_, i) => translate('batch-' + i, 'phased reply ' + i)),
  )
  const turns = rows('turn/start').slice(1)
  assert.equal(turns.length, 8)
  for (const { params } of turns) {
    const index = Number(JSON.parse(params.input[0].text).source.at(-1))
    assert.equal(results[index], 'Translation ' + params.threadId)
  }
  assert.equal(rows('thread/unsubscribe').length, 8)
  assert(!rows('thread/unsubscribe').some((r) => r.params.threadId === chat.threadId))
  await assert.rejects(translate('incomplete', 'phased reply commentary only'), /Codex/)
  assert.equal(await translate('legacy', 'ordinary reply'), 'partial')
  assert(ai.stop('open'))
  assert((await wait('open')).cancelled)
})
