'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { mkdtempSync, rmSync, readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { setTimeout: delay } = require('node:timers/promises')
const { create } = require('../../desktop/connect/index.cjs')
const { configure, defaults } = require('../../desktop/connect/ai.cjs')

const local = { model: 'base', base: 'http://127.0.0.1:2288/v1' }
const preference = ({ provider, model, effort, binding }) => ({ provider, model, effort, binding })

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'pv-routes-'))
  const path = join(dir, 'connections/providers.json')
  const requests = [],
    events = []
  t.mock.method(global, 'fetch', async (url, options) => {
    if (url.endsWith('/models'))
      return Response.json({
        data: [
          { id: 'base', input_modalities: ['text'] },
          { id: 'next', input_modalities: ['text', 'image'], supported_reasoning_efforts: ['deep'] },
        ],
      })
    requests.push({ url, ...JSON.parse(options.body) })
    return Response.json({ choices: [{ message: { content: 'Response' } }] })
  })
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: (text) => Buffer.from('encrypted-' + text),
    decryptString: (value) => value.toString().slice('encrypted-'.length),
  }
  let client
  const open = () => {
    client?.close()
    client = create({ dir, electron: { safeStorage }, send: (event) => events.push(event) })
  }
  open()
  t.after(() => {
    client.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const invoke = (op, data) => client.invoke('connect.' + op, data)
  async function answer(id, extra) {
    await invoke('ask', { id, question: 'Which metric?', ...extra })
    for (let i = 0; i < 100; i++) {
      if (events.some((e) => e.id === id && e.type === 'done')) return
      await delay(5)
    }
    assert.fail('Missing completion')
  }
  return { invoke, open, requests, path, answer }
}

test('session model and effort affect only one question, never translation or global defaults', async (t) => {
  const { invoke, requests, answer, path } = fixture(t)
  await invoke('save', { local, provider: 'api', api: { model: 'remote' }, translation: 'local' })
  await invoke('models', { provider: 'local' })
  const before = readFileSync(path)
  const status = await invoke('status')
  assert.equal(status.provider, 'api')
  const route = status.routes.local
  assert.equal(route.model, 'base')
  assert.equal(route.capabilities.vision, false)
  const selected = { ...preference(route), model: 'next', effort: 'deep' }
  const expected = { provider: 'local', model: 'next', effort: 'deep', base: local.base }
  await answer('chat', { preference: selected, expected, image: 'data:image/png;base64,YQ==' })
  assert.equal(requests[0].model, 'next')
  assert.equal(requests[0].reasoning_effort, 'deep')
  assert.equal(requests[0].url, local.base + '/chat/completions')
  assert.equal(requests[0].messages.at(-1).content[1].type, 'image_url')
  await invoke('translate', { id: 'tr', text: 'term', preference: selected })
  assert.equal(requests[1].model, local.model)
  assert.equal(requests[1].reasoning_effort, undefined)
  assert.deepEqual(readFileSync(path), before)
  for (const change of [
    { model: 'another' },
    { effort: 'arbitrary' },
    { binding: 'stale' },
    { provider: 'api' },
  ])
    await assert.rejects(invoke('ask', { id: 'invalid', preference: { ...selected, ...change }, expected }))
  await assert.rejects(
    invoke('ask', {
      id: 'invalid',
      preference: selected,
      expected: { ...expected, base: 'http://127.0.0.1:9998/v1' },
    }),
  )
  await assert.rejects(
    invoke('ask', { id: 'image', preference: preference(route), image: 'data:image/png;base64,YQ==' }),
    /supports images/,
  )
  assert.equal(requests.length, 2)
})

test('saved session survives relaunch and rejects a removed connection even after reconnection', async (t) => {
  const { invoke, open, requests, answer } = fixture(t)
  const { routes } = await invoke('save', { local })
  const saved = preference(routes.local)
  assert.match(saved.binding, /^[a-f0-9]{64}$/)
  open()
  await answer('reopen', { preference: saved })
  assert.equal(requests.length, 1)
  await invoke('disconnect', { provider: 'local' })
  await assert.rejects(invoke('ask', { id: 'revoked', preference: saved }))
  const next = await invoke('save', { local })
  assert.notEqual(next.routes.local.binding, saved.binding)
  await assert.rejects(invoke('ask', { id: 'stale', preference: saved }), /Connection changed/)
  const newest = await invoke('save', { local: { base: 'http://127.0.0.1:8899/v1' } })
  assert.notEqual(newest.routes.local.binding, next.routes.local.binding)
  await assert.rejects(invoke('ask', { id: 'changed', preference: preference(next.routes.local) }))
  assert.equal(requests.length, 1)
})

test('API key replacement invalidates remembered routes without exposing keys or secret bytes', async (t) => {
  const { invoke, open, requests } = fixture(t)
  const { routes } = await invoke('save', { api: { model: 'api-test', key: 'dummy-credential' } })
  const saved = preference(routes.api)
  assert(!JSON.stringify(routes).includes('dummy-credential'))
  assert(!('secret' in routes.api))
  const { routes: updated } = await invoke('save', {
    api: { key: 'second-credential' },
    bindings: { api: 'spoof' },
  })
  assert.notEqual(saved.binding, updated.api.binding)
  open()
  await assert.rejects(invoke('ask', { id: 'stale', preference: saved }))
  assert.equal(requests.length, 0)
})

test('legacy preferences get stable bindings until permissions change, model changes alone preserve them', async (t) => {
  const { invoke, path, open } = fixture(t)
  writeFileSync(path, JSON.stringify({ ...defaults, provider: 'local', local }))
  open()
  const before = (await invoke('status')).routes.local
  open()
  const after = (await invoke('save', { local: { model: 'next' } })).routes.local
  assert.equal(before.binding, after.binding)
  assert.equal(after.model, 'next')
  const enabled = configure(defaults, { linked: true, choices: { claude: { enabled: true } } })
  const revoked = configure(enabled, { linked: false, choices: { claude: null } })
  assert.notEqual(enabled.bindings.codex, revoked.bindings.codex)
  assert.notEqual(enabled.bindings.claude, revoked.bindings.claude)
})

test('same-address translation changes invalidate a pending approval before transport', async (t) => {
  const { translationService } = require('../../src/translation-service.js')
  const { invoke, requests } = fixture(t)
  const language = (_, en) => en
  const before = await invoke('save', {
    provider: 'local', local,
    translation: 'api',
    api: { base: 'https://provider.example/tenant-path/v1', model: 'local-in-name-only', key:'first' },
  })
  const service = translationService(before, language)
  assert.equal(service.target,'provider.example · local-in-name-only')
  assert.match(service.caution,/charges/)
  assert(!service.target.includes('tenant-path'))
  const after = await invoke('save',{api:{key:'other'}})
  const next = translationService(after, language)
  assert.equal(next.target,service.target)
  assert.notEqual(next.key,service.key)
  const translate = (id, expected) =>
    invoke('translate', { id, provider:expected.provider, expected, text:'Example', lang:'zh' })
  await assert.rejects(translate('key',service.expected),/provider changed/)
  const localCfg = await invoke('save',{translation:'local'})
  await assert.rejects(translate('service',next.expected),/provider changed/)
  assert.equal(requests.length,0)
  const selected = translationService(localCfg,language)
  assert.equal(selected.target,'127.0.0.1:2288 · base')
  assert.match(selected.caution,/forward/)
  assert.equal(await translate('fresh',selected.expected),'Response')
  assert.equal(requests.length,1)
  assert.equal(requests[0].url,local.base+'/chat/completions')
  assert(!JSON.stringify(requests).includes(selected.expected.binding))
})
