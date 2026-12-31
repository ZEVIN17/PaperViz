'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { mkdtempSync, readFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { setImmediate: tick } = require('node:timers/promises')
const { create } = require('../../desktop/connect/index.cjs')
const { configure, defaults } = require('../../desktop/connect/ai.cjs')
const { translationService } = require('../../src/translation-service.js')

const chat = { model: 'research', effort: 'high' }
const fast = { model: 'translate', effort: 'low' }
const extra = { model: 'comparison', effort: 'medium' }
const service = (status) => translationService(status, (_, en) => en)
function preference(route, option) {
  return { provider: route.provider, binding: route.binding, ...option }
}
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'pv-model-selection-'))
  const requests = [],
    events = []
  let encryptionId = 0
  const storage = {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from(++encryptionId + ':' + s),
    decryptString: (s) => s.toString().replace(/^\d+:/, ''),
  }
  t.mock.method(global, 'fetch', async (url, options) => {
    if (url.endsWith('/models'))
      return Response.json({
        data: [chat, fast, extra].map(({ model, effort }) => ({
          id: model,
          supported_reasoning_efforts: [effort],
          input_modalities: model === extra.model ? ['text', 'image'] : ['text'],
        })),
      })
    requests.push({ url, ...JSON.parse(options.body) })
    return Response.json({ choices: [{ message: { content: 'Response' } }] })
  })
  let client
  function open() {
    client?.close()
    client = create({ dir, electron: { safeStorage: storage }, send: (e) => events.push(e) })
  }
  open()
  t.after(() => {
    client.close()
    rmSync(dir, { recursive: true, force: true })
  })
  return {
    open,
    requests,
    events,
    read: () => readFileSync(join(dir, 'connections/providers.json')),
    call: (op, data) => client.invoke('connect.' + op, data),
  }
}

for (const provider of ['local', 'api']) {
  test(provider + ' retains distinct chat, translation, and per-chat models on reopen', async (t) => {
    const { open, requests, events, read, call } = setup(t)
    const base = provider === 'api' ? 'https://example.invalid/v1' : 'http://127.0.0.1:6331/v1'
    const selected = await call('save', {
      provider,
      translation: provider,
      [provider]: { base, model: chat.model },
      choices: { [provider]: { ...chat, enabled: true, presets: [extra, extra, { ...chat, effort: '' }] } },
      translationChoices: { [provider]: fast },
    })
    const prior = read()
    open()
    const status = await call('status')
    assert.deepEqual(status, selected)
    assert.deepEqual(status.routes[provider].presets, [extra, { ...chat, effort: '' }])
    assert.equal(status.translationRoute.model, fast.model)
    assert.equal(status.translationRoute.effort, fast.effort)
    assert.equal(status.translationRoute.binding, status.binding)
    assert.equal(
      status.translationRoute.capabilities.translationConcurrency,
      status.capabilities.translationConcurrency,
    )
    const expected = service(status).expected
    const pref = preference(status, extra)
    await call('ask', { id: 'chat', question: 'Ask' })
    await call('ask', { id: 'other', question: 'Other', preference: pref, expected: { ...pref, base } })
    await call('translate', { id: 'tr', text: 'source', preference: pref, expected })
    await tick()
    assert.equal(events.filter((e) => e.type === 'done').length, 2)
    assert.deepEqual(
      requests.map(({ model, reasoning_effort: effort }) => ({ model, effort })),
      [chat, extra, fast],
    )
    assert(requests.every((r) => r.url === base + '/chat/completions'))
    assert.deepEqual(prior, read())
    await assert.rejects(
      call('ask', { id: 'not-chat', preference: preference(status, fast) }),
      /Connection changed/,
    )
    await assert.rejects(
      call('ask', { id: 'unauthorized', preference: { ...pref, effort: 'unknown' } }),
      /Connection changed/,
    )
    await assert.rejects(
      call('translate', { id: 'stale', expected: { ...expected, ...chat }, text: 'x' }),
      /provider changed/,
    )
    await call('save', { choices: { [provider]: { presets: [] } } })
    await assert.rejects(call('ask', { id: 'removed', preference: pref }), /Connection changed/)
    assert.equal(requests.length, 3)
    const current = await call('save', { translationChoices: { [provider]: null } })
    assert.equal(current.translationModel, chat.model)
    assert.equal(current.translationEffort, chat.effort)
    assert.equal(current.binding, status.binding)
    await assert.rejects(call('translate', { id: 'changed', expected, text: 'x' }), /provider changed/)
  })
}

test('a translation-only endpoint can translate without a chat model and disconnect removes its selection', async (t) => {
  const { call, requests, open } = setup(t)
  const status = await call('save', {
    provider: 'local',
    translation: 'local',
    translationChoices: { local: fast },
  })
  assert(!status.ready && status.translationReady)
  const expected = service(status).expected
  await call('translate', { id: 'tr', text: 'Source', expected })
  assert.equal(requests[0].model, fast.model)
  await assert.rejects(call('ask', { id: 'no-chat', question: 'Ask' }), /Connect a provider/)
  await call('disconnect', { provider: 'local' })
  open()
  assert.deepEqual((await call('status')).translationChoices, {})
  await assert.rejects(call('translate', { id: 'revoked', text: 'x', expected }), /provider changed/)
  const restored = await call('save', { translationChoices: { local: fast } })
  assert.notEqual(service(restored).expected.binding, expected.binding)
  await assert.rejects(call('translate', { id: 'old', text: 'x', expected }), /provider changed/)
  assert.equal(requests.length, 1)
})

test('changing endpoint or credentials removes old presets, levels and catalog and invalidates old approvals', async (t) => {
  const { call, requests } = setup(t)
  for (const change of [{ key: 'another' }, { base: 'https://different.invalid/v1', model: chat.model }]) {
    await call('save', {
      provider: 'api',
      translation: 'api',
      api: { base: 'https://example.invalid/v1', model: chat.model, key: 'old' },
      choices: { api: { ...chat, presets: [extra] } },
      translationChoices: { api: fast },
    })
    await call('models', { provider: 'api' })
    const previous = await call('status')
    assert(previous.catalog)
    assert.equal(previous.capabilities.vision, false)
    const current = await call('save', { api: change })
    assert.notEqual(current.binding, previous.binding)
    assert.equal(current.catalog, null)
    assert.equal(current.translationChoices.api, undefined)
    assert.deepEqual(current.presets, [])
    assert.equal(current.effort, '')
    await assert.rejects(
      call('ask', { id: 'unsafe', preference: preference(previous, extra) }),
      /Connection changed/,
    )
    await assert.rejects(
      call('translate', { id: 'unsafe', text: 'x', expected: service(previous).expected }),
      /provider changed/,
    )
    assert.equal(requests.length, 0)
  }
})

test('the catalog probed with an unsaved key cannot authorize a chat on the saved account', async (t) => {
  const { call, requests } = setup(t)
  const status = await call('save', { provider: 'api', api: { model: chat.model, key: 'saved' } })
  const probe = await call('models', { provider: 'api', api: { key: 'unsaved' } })
  assert(probe.items.some(({ id }) => id === extra.model))
  assert.equal((await call('status')).catalog, null)
  await assert.rejects(
    call('ask', { id: 'other-account', preference: preference(status, extra) }),
    /Connection changed/,
  )
  assert.equal(requests.length, 0)
})

for (const provider of ['local', 'api']) {
  test(provider + ' promotes only the verified menu for the newly saved connection', async (t) => {
    const { call, requests } = setup(t)
    const endpoint =
      provider === 'local'
        ? { base: 'http://127.0.0.1:11211/v1' }
        : { base: 'https://demo.invalid/v1', key: 'temporary' }
    await call('models', { provider, [provider]: endpoint })
    assert.equal((await call('status')).routes[provider].catalog, null)
    const data = { provider, [provider]: { ...endpoint, model: chat.model } }
    const status = await call('save', data)
    assert.equal(status.capabilities.vision, false)
    assert.deepEqual(status.capabilities.effort, ['high'])
    assert(!JSON.stringify(status).includes('temporary'))
    await assert.rejects(
      call('ask', { id: 'blocked', question: 'Check', image: 'data:image/png;base64,YQ==' }),
      /supports images/,
    )
    assert.equal(requests.length, 0)
    await call('disconnect', { provider })
    assert.equal((await call('save', data)).catalog, null)
    const next = { ...endpoint, base: endpoint.base + '/new' }
    await call('models', { provider, [provider]: next })
    const changed = provider === 'api' ? { key: 'different' } : { protocol: 'anthropic' }
    assert.equal(
      (await call('save', { [provider]: { ...next, model: chat.model, ...changed } })).catalog,
      null,
    )
  })
}

for (const only of ['ask', 'translate']) {
  test(
    only + ' only never grants the other purpose on a fresh native or changed API connection',
    async (t) => {
      const { call, open, requests } = setup(t)
      const ask = only === 'ask'
      const single = (kind) => (ask ? { provider: kind } : { translation: kind })
      const codex = configure(defaults, {
        ...single('codex'),
        linked: true,
        choices: { codex: { enabled: true, ...(ask && chat) } },
        ...(!ask && { translationChoices: { codex: fast } }),
      })
      const { createAI } = require('../../desktop/connect/ai.cjs')
      const ai = createAI({ electron: {}, send() {}, config: () => codex })
      assert.equal(ai.describe(codex).ready, ask)
      assert.equal(ai.describe(codex).translationReady, !ask)
      assert.throws(
        () => ai.start({ id: 'forbidden', text: 'example', question: 'example' }, ask),
        /Connect a provider/,
      )
      ai.disconnect()
      for (const patch of [
        { base: 'https://new.invalid/v1' },
        { protocol: 'anthropic' },
        { key: 'second' },
      ]) {
        await call('save', {
          provider: 'api',
          translation: 'api',
          api: { base: 'https://old.invalid/v1', protocol: 'openai', model: chat.model, key: 'old' },
          translationChoices: { api: fast },
        })
        const updated = await call('save', {
          ...single('api'),
          api: { ...patch, model: ask ? extra.model : '' },
          ...(!ask && { translationChoices: { api: extra } }),
        })
        assert.equal(updated.ready, ask)
        assert.equal(updated.translationReady, !ask)
        open()
        const restored = await call('status')
        assert.equal(restored.ready, ask)
        assert.equal(restored.translationReady, !ask)
        await assert.rejects(
          call(ask ? 'translate' : 'ask', { id: 'blocked', text: 'X', question: 'X' }),
          /Connect a provider/,
        )
        assert.equal(requests.length, 0)
        const both = await call('save', {
          provider: 'api',
          translation: 'api',
          api: { model: chat.model },
          translationChoices: { api: null },
        })
        assert(both.ready && both.translationReady)
        assert.equal(both.translationModel, chat.model)
      }
    },
  )
}

test('a protocol change interrupts active work and invalidates approvals even at the same URL', async (t) => {
  const { call } = setup(t)
  const old = await call('save', {
    translation: 'api',
    api: { model: chat.model },
    choices: { api: { presets: [extra] } },
    translationChoices: { api: fast },
  })
  const waiting = Promise.withResolvers()
  const began = Promise.withResolvers()
  t.mock.method(global, 'fetch', (_, options) => {
    began.resolve(options.signal)
    return waiting.promise
  })
  const pending = call('translate', { id: 'old', text: 'Sample', expected: service(old).expected })
  const signal = await began.promise
  const changed = await call('save', { api: { protocol: 'anthropic', model: chat.model } })
  assert(signal.aborted)
  await assert.rejects(pending, /Stopped/)
  waiting.resolve(new Response(''))
  assert.deepEqual(changed.routes.api.presets, [])
  assert.equal(changed.translationChoices.api, undefined)
  assert.notEqual(changed.routes.api.binding, old.routes.api.binding)
  const expected = service(changed).expected
  assert.equal(expected.protocol, 'anthropic')
  await assert.rejects(
    call('translate', { id: 'stale', text: 'Sample', expected: { ...expected, protocol: 'openai' } }),
    /provider changed/,
  )
})

test('a malformed model pair cannot change a saved destination, options or enabled grant', async (t) => {
  const { call, read } = setup(t)
  await call('save', { local: { model: chat.model }, translationChoices: { local: fast } })
  const before = read()
  for (const v of [
    { model: '-flag' },
    { model: 'x\nwrong' },
    { model: '  ' },
    { model: 'x', effort: '-override' },
    { model: 'x', effort: 12 },
    { model: 'x', effort: 'a'.repeat(81) },
    { model: 'x', base: 'https://example.invalid' },
    { model: 'x', enabled: true },
    { model: 'x', secret: 'fake' },
    { model: 'x'.repeat(201) },
    ['not-an-option'],
  ]) {
    await assert.rejects(call('save', { translationChoices: { local: v } }), /Invalid model/)
    await assert.rejects(call('save', { choices: { local: { presets: [v] } } }), /Invalid model/)
  }
  await assert.rejects(call('save', { translationChoices: { unknown: fast } }), /Invalid model/)
  await assert.rejects(
    call('save', { local: { model: chat.model }, choices: { local: extra } }),
    /selections disagree/,
  )
  await assert.rejects(
    call('save', { choices: { local: { presets: Array(65).fill(extra) } } }),
    /Invalid model/,
  )
  assert.deepEqual(read(), before)
})

test('native adapters receive independent option pairs without adding threads, tools or permissions', async (t) => {
  const modulePath = require.resolve('../../desktop/connect/ai.cjs')
  const old = require.cache[modulePath]
  const trace = []
  const run = async ({ model, effort }) => {
    trace.push({ model, effort })
    return { text: 'Reply' }
  }
  const menu = {
    items: [chat, fast, extra].map((v) => ({ id: v.model, effort: [v.effort] })),
    verified: true,
  }
  t.mock.method(require('../../desktop/connect/codex.cjs'), 'createCodex', () => ({
    run,
    models: async () => menu,
    disconnect() {},
  }))
  t.mock.method(require('../../desktop/connect/agents.cjs'), 'runAgent', async (_kind, _cwd, opts) =>
    opts.job ? run(opts) : menu,
  )
  delete require.cache[modulePath]
  t.after(() => {
    require.cache[modulePath] = old
  })
  const { createAI } = require(modulePath)
  for (const provider of ['codex', 'claude', 'dsh', 'opencode']) {
    const cfg = configure(defaults, {
      provider,
      translation: provider,
      linked: true,
      choices: {
        [provider]: {
          ...chat,
          enabled: true,
          presets: [extra, { model: 'gone' }, { ...extra, effort: 'wrong' }],
        },
      },
      translationChoices: { [provider]: fast },
    })
    const ai = createAI({ electron: {}, send: () => {}, config: () => cfg })
    await ai.models(provider)
    const status = ai.describe(cfg)
    assert.deepEqual(status.capabilities.effort, ['high'])
    assert.deepEqual(status.translationRoute.capabilities.effort, ['low'])
    assert.throws(
      () => ai.start({ id: 'removed', preference: preference(status, { model: 'gone', effort: '' }) }),
      /model is unavailable/,
    )
    assert.throws(
      () =>
        ai.start({ id: 'removed-level', preference: preference(status, { ...extra, effort: 'wrong' }) }),
      /effort level/,
    )
    ai.start({ id: 'a', question: 'question' })
    ai.start({ id: 'b', question: 'alternate', preference: preference(status, extra) })
    await ai.start(
      { id: 't', text: 'Source', expected: service({ ...status, translation: provider }).expected },
      true,
    )
    assert.deepEqual(trace.splice(0), [chat, extra, fast])
    ai.disconnect()
  }
})
