'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { configure, defaults } = require('../desktop/connect/ai.cjs')

const choice = (model, effort = '') => ({ model, effort })
const all = {
  model: 'careful',
  effort: 'high',
  presets: [choice('quick', 'low'), choice('careful', 'medium')],
  translation: choice('quick', 'medium'),
}

test('The setup form uses actual grants and suggests distinct chat shortcuts before alternative effort levels', async () => {
  const { modelPurpose, nextPreset } = await import('../src/model-preferences.js')
  const same = { provider: 'codex', translation: 'codex' }
  assert.equal(modelPurpose(same, 'codex'), 'both')
  assert.equal(modelPurpose({ ...same, ready: true }, 'codex'), 'ask')
  assert.equal(modelPurpose({ ...same, translationReady: true }, 'codex'), 'translate')
  assert.equal(modelPurpose({ ...same, ready: true, translationReady: true }, 'codex'), 'both')
  const items = [{ id: 'careful', effort: ['low', 'high'] }, { id: 'quick' }]
  const used = [choice('careful', 'high')]
  for (const suggestion of [choice('quick'), choice('careful'), choice('careful', 'low')]) {
    assert.deepEqual(nextPreset(items, used), suggestion)
    used.push(suggestion)
  }
  assert.equal(nextPreset(items, used), undefined)
})

test('Native settings independently change chat, translation and saved chat shortcuts', async () => {
  const { modelDraft, modelUpdate } = await import('../src/model-preferences.js')
  for (const kind of ['codex', 'claude']) {
    const plan = modelUpdate({}, kind, 'both', all)
    const combined = configure(defaults, plan)
    assert.equal(combined.translation, kind)
    assert.equal(combined.provider, kind)
    assert.equal(combined.choices[kind].enabled, true)
    assert.deepEqual(modelDraft(combined, kind), all)
    const newTranslation = { ...all, translation: choice('careful', 'low') }
    const changed = configure(combined, modelUpdate(combined, kind, 'translate', newTranslation))
    assert.deepEqual(changed.choices, combined.choices)
    assert.deepEqual(changed.translationChoices[kind], newTranslation.translation)
    const linked = configure(changed, modelUpdate(changed, kind, 'both', { ...all, translation: null }))
    assert.equal(linked.translationChoices[kind], undefined)
    const prior = {
      ...linked,
      translationModel: 'careful',
      translationEffort: 'high',
      translationReady: true,
    }
    const chatOnly = configure(linked, modelUpdate(prior, kind, 'ask', { ...all, model: 'third' }))
    assert.equal(chatOnly.choices[kind].model, 'third')
    assert.deepEqual(chatOnly.translationChoices[kind], choice('careful', 'high'))
  }
})

test('Endpoint drafts clear credentials and capabilities. Updating translation leaves chat intact.', async () => {
  const { modelDraft, changeConnection, modelUpdate } = await import('../src/model-preferences.js')
  const url = 'https://proxy.example/v1'
  const original = { ...all, base: url, key: 'fixture', hasKey: true, protocol: 'openai' }
  for (const changed of [
    changeConnection(original, 'base', url + '/other'),
    changeConnection(original, 'protocol', 'anthropic'),
  ]) {
    assert.equal(changed.key, '')
    assert.equal(changed.hasKey, false)
    assert.deepEqual(changed.presets, [])
    assert.equal(changed.translation, null)
    assert.equal(changed.effort, '')
  }
  assert.equal(changeConnection(original, 'protocol', 'anthropic').base, url)
  const oldApi = modelDraft({ api: { base: 'https://api.openai.com/v1', model: 'one' } }, 'api')
  assert.equal(oldApi.protocol, 'openai')
  assert.equal(changeConnection(oldApi, 'protocol', 'anthropic').base, 'https://api.anthropic.com/v1')
  const state = configure(defaults, modelUpdate({}, 'local', 'both', { ...all, base: defaults.local.base }))
  const old = modelDraft(state, 'local')
  const next = configure(
    state,
    modelUpdate(state, 'local', 'translate', { ...old, translation: choice('third') }),
  )
  assert.deepEqual(next.local, state.local)
  assert.deepEqual(next.choices, state.choices)
  const moved = changeConnection(old, 'protocol', 'anthropic')
  const translateOnly = configure(
    next,
    modelUpdate(next, 'local', 'translate', { ...moved, translation: choice('another') }),
  )
  assert.equal(translateOnly.local.model, '')
  assert.deepEqual(translateOnly.choices.local.presets, [])
  assert.equal(translateOnly.translationChoices.local.model, 'another')
})

test('Stored chat shortcuts survive a cold catalog but retain their exact authorization and model capabilities', async () => {
  const { chatShortcuts } = await import('../src/model-preferences.js')
  const { routeFor, preferenceOf } = await import('../src/entries.js')
  const local = {
    ...all,
    provider: 'local',
    ready: true,
    binding: 'local-1',
    protocol: 'anthropic',
    capabilities: { vision: true, effort: ['high'] },
    base: 'private',
  }
  const config = { routes: { local, api: { ...local, provider: 'api', ready: false } } }
  const list = chatShortcuts(config.routes)
  assert.equal(list.length, 3)
  assert.equal(JSON.stringify(list).includes('private'), false)
  const selected = routeFor(config, list[1])
  assert.equal(selected.ready, true)
  assert.equal(selected.protocol, 'anthropic')
  assert.equal(selected.capabilities.vision, null)
  assert.deepEqual(preferenceOf(selected), { ...all.presets[0], provider: 'local', binding: 'local-1' })
  assert.equal(routeFor(config, { ...list[1], binding: 'revoked' }).ready, false)
  assert.equal(routeFor(config, { ...list[1], effort: 'medium' }).ready, false)
  local.catalog = { items: [{ id: 'quick', effort: ['low'], vision: false }] }
  assert.equal(routeFor(config, list[1]).capabilities.vision, false)
  local.catalog.items[0].effort = []
  assert.equal(routeFor(config, list[1]).ready, false)
  config.routes.dsh = { ...local, provider: 'dsh' }
  assert.equal(routeFor(config, { ...list[1], provider: 'dsh' }).ready, true)
  assert.equal(routeFor(config, { ...list[1], provider: 'dsh', effort: 'medium' }).ready, false)
})
test('indexed shortcut labels match the live choice after a refresh, including stale tiers and duplicate IDs', async () => {
  const { chatShortcuts } = await import('../src/model-preferences.js')
  const { routeFor } = await import('../src/entries.js')
  for (const provider of ['codex', 'opencode', 'claude', 'local', 'api', 'dsh']) {
    const items = Array.from({ length: 200 }, (_, i) => ({
      id: 'm' + i,
      name: 'Model ' + i,
      effort: i % 2 ? ['low', 'high'] : [],
    }))
    items.push({ id: 'm3', name: 'Another label', effort: [] })
    const presets = Array.from({ length: 60 }, (_, i) => choice('m' + i, 'high'))
    const config = {
      routes: {
        [provider]: {
          provider,
          model: 'm3',
          effort: 'high',
          ready: true,
          binding: 'one',
          presets: [...presets, choice('manual')],
          catalog: { items },
        },
      },
    }
    const before = chatShortcuts(config.routes)
    assert.equal(before.length, 61)
    assert.equal(before[0].label, 'Model 3')
    for (const p of before) assert.equal(p.available, routeFor(config, p).ready)
    items[3].effort = ['low']
    for (const p of chatShortcuts(config.routes)) assert.equal(p.available, routeFor(config, p).ready)
    config.routes[provider].binding = 'two'
    for (const p of before) assert.equal(routeFor(config, p).ready, false)
  }
})
