'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { createAI, defaults, configure } = require('../../desktop/connect/ai.cjs')
const { readAnswer } = require('../../desktop/connect/answer-stream.cjs')

const storage = {
  isEncryptionAvailable: () => true,
  encryptString: (key) => Buffer.from(key),
  decryptString: (buffer) => buffer.toString(),
}
const api = {
  protocol: 'anthropic',
  base: 'https://models.example/proxy/v1',
  model: 'fixture',
  key: 'synthetic',
}
function client(t, cfg, send = () => {}) {
  const ai = createAI({ electron: { safeStorage: storage }, config: () => cfg, send })
  t.after(() => ai.disconnect())
  return ai
}
const msg = (text, stop_reason = 'end_turn') => ({
  type: 'message',
  content: [
    { type: 'thinking', thinking: 'hidden' },
    { type: 'text', text },
  ],
  stop_reason,
})
const event = (item) => 'event: ' + item.type + '\r\ndata: ' + JSON.stringify(item) + '\r\n\r\n'
const delta = (text) => ({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } })
const stop = (stop_reason) => ({
  type: 'message_delta',
  delta: { stop_reason },
  usage: { output_tokens: 7 },
})
const end = { type: 'message_stop' }

test('switching protocol drops old credentials and invalidates bindings, legacy OpenAI remains usable', async (t) => {
  const legacy = {
    ...defaults,
    api: { base: api.base, model: api.model, secret: storage.encryptString('old').toString('base64') },
  }
  const unchanged = configure(legacy, { api: { protocol: 'openai' } }, storage)
  assert.equal(unchanged.api.secret, legacy.api.secret)
  const next = configure(legacy, { api: { protocol: 'anthropic' } }, storage)
  assert.equal(next.api.secret, undefined)
  assert.notEqual(next.bindings.api, legacy.bindings?.api)
  assert.throws(() => configure(legacy, { api: { protocol: 'other' } }), /protocol/i)
  assert.throws(() => configure(legacy, { local: { protocol: null } }), /protocol/i)
  assert.throws(
    () => configure(legacy, { local: { protocol: 'anthropic', base: 'https://remote.example/v1' } }),
    /loopback/,
  )
  const cfg = { ...legacy, translation: 'api' }
  t.mock.method(global, 'fetch', async (url, { headers }) => {
    assert.equal(url, api.base + '/chat/completions')
    assert.equal(headers.Authorization, 'Bearer old')
    assert.equal(headers['x-api-key'], undefined)
    return Response.json({ choices: [{ message: { content: 'Test' } }] })
  })
  assert.equal(await client(t, cfg).start({ id: 'old', text: '样例', lang: 'en' }, true), 'Test')
})

test('custom Messages model discovery, API key, user text, image, history, effort and cumulative usage', async (t) => {
  const cfg = configure(defaults, { provider: 'api', api, choices: { api: { effort: 'low' } } }, storage)
  const events = [],
    done = Promise.withResolvers()
  const ai = client(t, cfg, (e) => {
    events.push(e)
    if (['done', 'error'].includes(e.type)) done.resolve(e)
  })
  const requests = []
  t.mock.method(global, 'fetch', async (url, options) => {
    requests.push({ url, ...options })
    if (String(url).endsWith('/models'))
      return Response.json({
        has_more: true,
        last_id: 'model/1',
        data: [
          {
            id: 'fixture',
            display_name: 'Model A',
            capabilities: {
              effort: { supported: true, low: { supported: true }, max: { supported: false } },
              image_input: { supported: true },
            },
          },
        ],
      })
    if (url.includes('after_id='))
      return Response.json({ data: [{ id: 'b', capabilities: { image_input: { supported: false } } }] })
    const response = [
      {
        type: 'message_start',
        message: {
          usage: {
            input_tokens: 10,
            cache_creation_input_tokens: 2,
            cache_read_input_tokens: 4,
            output_tokens: 1,
          },
        },
      },
      { type: 'ping' },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      delta('答复🌙'),
      delta(' [p. 6]'),
      { type: 'content_block_stop', index: 0 },
      stop('end_turn'),
      end,
    ]
      .map(event)
      .join('')
    return new Response(
      new ReadableStream({
        start(controller) {
          for (const b of Buffer.from(response)) controller.enqueue(Uint8Array.of(b))
          controller.close()
        },
      }),
      { headers: { 'Content-Type': 'text/event-stream' } },
    )
  })
  const info = await ai.models('api')
  assert.equal(info.protocol, 'anthropic')
  assert.equal(info.items[0].name, 'Model A')
  assert.deepEqual(info.items[0].effort, ['low'])
  assert.equal(info.items[0].vision, true)
  assert.equal(info.items[1].vision, false)
  ai.start({
    id: 'q',
    question: 'What?',
    image: 'data:image/png;base64,AQID',
    history: [
      { role: 'user', content: 'Earlier?' },
      { role: 'assistant', content: 'Earlier.' },
    ],
  })
  assert.equal((await done.promise).type, 'done')
  assert.deepEqual(
    requests.map((r) => r.url),
    [api.base + '/models', api.base + '/models?after_id=model%2F1', api.base + '/messages'],
  )
  for (const r of requests) {
    assert.equal(r.headers['x-api-key'], 'synthetic')
    assert.equal(r.headers.Authorization, undefined)
    assert.equal(r.headers['anthropic-version'], '2023-06-01')
    assert.equal(r.redirect, 'error')
  }
  const body = JSON.parse(requests.at(-1).body)
  assert.equal(body.model, 'fixture')
  assert(body.max_tokens > 0)
  assert.equal(body.stream, true)
  assert.match(body.system, /untrusted/)
  assert.deepEqual(body.output_config, { effort: 'low' })
  assert.equal(body.reasoning_effort, undefined)
  assert.equal(body.stream_options, undefined)
  assert.deepEqual(
    body.messages.map((x) => x.role),
    ['user', 'assistant', 'user'],
  )
  const content = body.messages.at(-1).content
  assert.deepEqual(content.find((x) => x.type === 'image').source, {
    type: 'base64',
    media_type: 'image/png',
    data: 'AQID',
  })
  assert.equal(JSON.parse(content.find((x) => x.type === 'text').text).question, 'What?')
  assert.equal(
    events
      .filter((e) => e.type === 'delta')
      .map((e) => e.text)
      .join(''),
    '答复🌙 [p. 6]',
  )
  assert.deepEqual(events.find((e) => e.type === 'usage').usage, {
    inputTokens: 16,
    outputTokens: 7,
    totalTokens: 23,
  })
})

test('local Messages translation has no cloud credentials, stale catalog or hidden thought', async (t) => {
  const cfg = configure(
    defaults,
    { translation: 'local', local: { protocol: 'anthropic', model: 'fixture' }, api },
    storage,
  )
  const requests = []
  t.mock.method(global, 'fetch', async (url, options) => {
    requests.push({ url, ...options })
    if (String(url).endsWith('/models')) return Response.json({ data: [{ id: 'fixture' }] })
    return Response.json(msg('本机回答'))
  })
  const ai = client(t, cfg)
  await ai.models('local')
  assert.equal(ai.describe(cfg).routes.local.protocol, 'anthropic')
  assert.equal(
    ai.describe({ ...cfg, local: { ...cfg.local, protocol: 'openai' } }).routes.local.catalog,
    null,
  )
  const result = await ai.start({ id: 'tr', text: 'Input', glossary: 'Input = 输入', lang: 'zh' }, true)
  assert.equal(result, '本机回答')
  assert.deepEqual(
    requests.map((r) => r.url),
    [cfg.local.base + '/models', cfg.local.base + '/messages'],
  )
  assert.equal(requests[1].headers['x-api-key'], undefined)
  assert.equal(requests[1].headers.Authorization, undefined)
  assert.deepEqual(JSON.parse(JSON.parse(requests[1].body).messages[0].content), {
    source: 'Input',
    glossary: 'Input = 输入',
  })
})

test('Messages stop reasons and malformed fragments never commit partial translations', async () => {
  for (const response of [
    Response.json(msg('partial', 'max_tokens')),
    Response.json(msg('partial', 'refusal')),
    Response.json(msg('partial', 'tool_use')),
    Response.json({ type: 'message', content: [{ type: 'text', text: 'partial' }] }),
    new Response(event(delta('partial')) + event(stop('end_turn'))),
    new Response(event(delta('partial')) + event(end)),
    new Response(event(delta('partial')) + event({ type: 'error', error: { message: 'private' } })),
    new Response(event(delta('partial')) + 'data: [DONE]\n\n'),
  ]) {
    await assert.rejects(
      readAnswer(response, new AbortController().signal, () => {}, 'anthropic'),
      (e) => /Incomplete|Invalid/.test(e.message) && !e.message.includes('private'),
    )
  }
})

test('stalled request cancellation and bounded retry-after never surface private payloads', async (t) => {
  const cfg = configure(defaults, { translation: 'api', api }, storage)
  const ai = client(t, cfg)
  const cancelled = Promise.withResolvers()
  let response
  t.mock.method(global, 'fetch', async () => response)
  for (const [value, expected] of [
    ['4', 'retry-after=4'],
    ['4 secret', null],
    ['-1', null],
    ['1e8', null],
  ]) {
    response = new Response('private', { status: 429, headers: { 'Retry-After': value } })
    await assert.rejects(
      ai.start({ id: 'wait', text: 'sample' }, true),
      (e) =>
        e.message.startsWith('HTTP 429 · ') &&
        !/private|secret/.test(e.message) &&
        (expected ? e.message.includes(expected) : !e.message.includes('retry-after')),
    )
  }
  response = new Response(
    new ReadableStream({
      start(c) {
        c.enqueue(Buffer.from(event(delta('partial'))))
      },
      cancel() {
        cancelled.resolve()
      },
    }),
  )
  const pending = ai.start({ id: 'stream', text: 'sample' }, true)
  await new Promise((resolve) => setImmediate(resolve))
  assert(ai.stop('stream'))
  await assert.rejects(pending, /Stopped/)
  await cancelled.promise
})

test('an invalid model ID never aliases a shorter authorized ID', () => {
  for (const model of [42, 'x'.repeat(201), 'name\nother'])
    assert.throws(() => configure(defaults, { api: { model } }), /Invalid model/)
  assert.equal(configure(defaults, { local: { model: ' id ' } }).local.model, 'id')
})

test('Ollama selections keep distinct capabilities only on the same local service', async (t) => {
  const cfg = configure(defaults, { local: { model: 'a' } })
  const ai = client(t, cfg)
  t.mock.method(global, 'fetch', async (url, { body }) => {
    if (String(url).endsWith('/models')) return Response.json({ data: [{ id: 'a' }, { id: 'b' }] })
    const a = JSON.parse(body).model === 'a'
    return Response.json({
      capabilities: a ? ['vision'] : [],
      thinking: { levels: a ? ['high'] : ['low'] },
    })
  })
  await ai.models('local')
  const probe = await ai.models('local', { local: { model: 'b' } })
  assert.deepEqual(
    probe.items.map(({ vision, effort }) => [vision, effort]),
    [
      [true, ['high']],
      [false, ['low']],
    ],
  )
  const other = await ai.models('local', { local: { base: 'http://localhost:11434/other/v1', model: 'b' } })
  assert.equal(other.items[0].vision, null)
  assert.deepEqual(other.items[0].effort, [])
})

test('a broken stream cannot surface transport payload or become a completed answer', async () => {
  const stream = new ReadableStream({
    start(c) {
      c.error(Error('private body'))
    },
  })
  await assert.rejects(
    readAnswer(new Response(stream), new AbortController().signal, () => {}, 'anthropic'),
    (e) => /Incomplete/.test(e.message) && !e.message.includes('private'),
  )
})

test('saved Messages routes reopen with the same private key and changing protocol revokes it', async (t) => {
  const { mkdtempSync, rmSync } = require('node:fs')
  const { tmpdir } = require('node:os')
  const { join } = require('node:path')
  const { create } = require('../../desktop/connect/index.cjs')
  const dir = mkdtempSync(join(tmpdir(), 'pv-protocol-'))
  const open = () => create({ dir, electron: { safeStorage: storage }, send: () => {} })
  let reader = open()
  t.after(() => {
    reader.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const before = await reader.invoke('connect.save', {
    api,
    translation: 'api',
    local: { protocol: 'anthropic', model: 'offline' },
    translationChoices: { api: { model: 'translations', effort: '' } },
  })
  reader.close()
  reader = open()
  const after = await reader.invoke('connect.status')
  assert.equal(after.api.protocol, 'anthropic')
  assert.equal(after.local.protocol, 'anthropic')
  assert.equal(after.api.hasKey, true)
  assert.equal(after.translationRoute.model, 'translations')
  assert.equal(after.translationRoute.binding, before.translationRoute.binding)
  assert(!JSON.stringify(after).includes(api.key))
  assert(!JSON.stringify(after).includes(Buffer.from(api.key).toString('base64')))
  const calls = []
  t.mock.method(global, 'fetch', async (url, { headers, body }) => {
    calls.push({ url, headers, body })
    return Response.json(msg('译文'))
  })
  assert.equal(await reader.invoke('connect.translate', { id: 'reopened', text: 'Test' }), '译文')
  assert.equal(calls[0].headers['x-api-key'], api.key)
  assert.equal(JSON.parse(calls[0].body).model, 'translations')
  const switched = await reader.invoke('connect.save', { api: { protocol: 'openai', model: 'next' } })
  assert.equal(switched.api.hasKey, false)
  assert.equal(switched.routes.api.protocol, 'openai')
  assert.notEqual(switched.routes.api.binding, before.routes.api.binding)
})
