'use strict'
const { createHash, randomUUID } = require('node:crypto')
const { native } = require('./detect.cjs')
const providers = [...native, 'api', 'local']
const changed =
  '连接已变更，请为此会话重新选择模型 · Connection changed. Choose a model for this chat again.'
const invalid = '模型参数不正确 · Invalid model option.'
const object = (v) => v && typeof v === 'object' && !Array.isArray(v)
const valid = (v, max) =>
  typeof v === 'string' && v.length <= max && v.trim() === v && !/[\x00-\x1f]/.test(v) && !v.startsWith('-')
const protocol = (v) => v.protocol || 'openai'
const differentEndpoint = (a, b) => a.base !== b.base || protocol(a) !== protocol(b)

// A preset identifies a model and a level, never a second destination or
// permission. Keep the pair exact so a changed level cannot inherit approval.
function option(v, provider) {
  if (
    !object(v) ||
    !v.model ||
    !valid(v.model, native.includes(provider) ? 512 : 200) ||
    !valid(v.effort === undefined ? '' : v.effort, 80) ||
    Object.keys(v).some((k) => k !== 'model' && k !== 'effort')
  )
    throw Error(invalid)
  return { model: v.model, effort: v.effort || '' }
}

// The initial provider names can both be Codex even before authorization.
// An explicitly single-purpose grant must not inherit the other default.
function purposeLimits(cfg, next, data) {
  const limits = { ...cfg.purposeLimits }
  for (const name of providers) {
    const custom = !native.includes(name)
    const allowed = (state) =>
      custom
        ? state[name].model || state.translationChoices?.[name]?.model
        : name === 'codex'
          ? state.linked
          : state.choices?.[name]?.enabled
    if (!allowed(next)) {
      delete limits[name]
      continue
    }
    const chat = data.provider === name
    const translate = data.translation === name
    const changed =
      custom && (differentEndpoint(cfg[name], next[name]) || cfg[name].secret !== next[name].secret)
    // Older multi-provider saves supplied a chat model for a secondary
    // endpoint alongside both defaults, so it remains available in chats.
    if (translate && (chat || (data.provider && data[name]?.model))) delete limits[name]
    else if (chat || translate) {
      const purpose = chat ? 'ask' : 'translate'
      if (!allowed(cfg) || changed) limits[name] = purpose
      else if (limits[name] !== purpose) delete limits[name]
    }
  }
  return limits
}

// Legacy files have no limits. Restore the saved grant directly because
// provider defaults in a full file do not express a fresh user choice.
function restoreLimits(limits) {
  if (limits === undefined) return {}
  if (
    !object(limits) ||
    Object.entries(limits).some(
      ([name, v]) => !providers.includes(name) || !['ask', 'translate'].includes(v),
    )
  )
    throw Error(invalid)
  return limits
}

function modelSettings(cfg, next, data) {
  const choices = { ...cfg.choices }
  const translationChoices = { ...cfg.translationChoices }
  for (const patch of [data.choices, data.translationChoices]) {
    if (patch !== undefined && (!object(patch) || Object.keys(patch).some((p) => !providers.includes(p))))
      throw Error(invalid)
  }
  for (const name of providers) {
    const custom = !native.includes(name)
    const change = data.choices?.[name]
    const tr = data.translationChoices?.[name]
    if (custom) {
      const moved = differentEndpoint(cfg[name], next[name])
      if (moved || cfg[name].secret !== next[name].secret) {
        delete choices[name]
        delete translationChoices[name]
      }
      if (moved && data[name]?.model === undefined) next[name].model = ''
    }
    const revoked =
      name === 'codex'
        ? cfg.linked && data.linked === false
        : !custom && choices[name]?.enabled && change?.enabled === false
    if (change === null || revoked) {
      delete choices[name]
      delete translationChoices[name]
      continue
    }
    if (tr === null) delete translationChoices[name]
    else if (tr !== undefined) translationChoices[name] = option(tr, name)
    if (change === undefined && !(custom && choices[name] && data[name]?.model !== undefined)) continue
    if (change !== undefined && !object(change)) throw Error(invalid)
    const prior = choices[name] || {}
    const {
      model = custom ? next[name].model : prior.model || '',
      effort = model === prior.model ? prior.effort || '' : '',
      enabled = !!prior.enabled,
      presets = prior.presets,
    } = change || {}
    if (!valid(model, custom ? 200 : 512) || !valid(effort, 80) || typeof enabled !== 'boolean')
      throw Error(invalid)
    if (custom && data[name]?.model === undefined && change?.model !== undefined)
      next[name] = { ...next[name], model }
    const entry = { model: custom ? next[name].model : model, effort, enabled }
    if (presets !== undefined) {
      if (!Array.isArray(presets) || presets.length > 64) throw Error(invalid)
      const unique = new Map()
      for (const item of presets) {
        const preset = option(item, name)
        unique.set(JSON.stringify(preset), preset)
      }
      entry.presets = [...unique.values()]
    }
    choices[name] = entry
  }
  return { choices, translationChoices }
}

// A chat can remember which authorized connection it used, never how to access it.
// Old installations get a stable local marker until the first explicit change.
function binding(cfg, provider, cwd) {
  const parts = [cwd || '', provider, cfg[provider]?.base, cfg.bindings?.[provider]]
  // Preserve all pre-protocol bindings for OpenAI-compatible endpoints.
  if (!native.includes(provider) && protocol(cfg[provider]) !== 'openai')
    parts.push(protocol(cfg[provider]))
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}
function restoreBindings(saved) {
  return Object.fromEntries(
    providers
      .filter((name) => typeof saved?.[name] === 'string' && /^[0-9a-f-]{36}$/.test(saved[name]))
      .map((name) => [name, saved[name]]),
  )
}
function rotateBindings(previous, next) {
  const bindings = { ...previous.bindings }
  for (const kind of providers) {
    const before = previous[kind],
      after = next[kind]
    const changed =
      kind === 'codex'
        ? previous.linked !== next.linked
        : native.includes(kind)
          ? !!previous.choices?.[kind]?.enabled !== !!next.choices?.[kind]?.enabled
          : differentEndpoint(before, after) ||
            before.secret !== after.secret ||
            Boolean(before.model) !== Boolean(after.model) ||
            (!after.model &&
              Boolean(previous.translationChoices?.[kind]) !== Boolean(next.translationChoices?.[kind]))
    if (changed) bindings[kind] = randomUUID()
  }
  return bindings
}
function withModel(cfg, provider, { model, effort }) {
  return {
    ...cfg,
    choices: { ...cfg.choices, [provider]: { ...cfg.choices?.[provider], model, effort } },
    ...(!native.includes(provider) && { [provider]: { ...cfg[provider], model } }),
  }
}
function translationConfig(cfg) {
  const option = cfg.translationChoices?.[cfg.translation]
  return option ? withModel(cfg, cfg.translation, option) : cfg
}
function sessionConfig(cfg, route, preference) {
  const { provider, model, effort } = preference
  if (
    !route.ready ||
    provider !== route.provider ||
    preference.binding !== route.binding ||
    !valid(model, native.includes(provider) ? 512 : 200) ||
    !valid(effort, 80)
  )
    throw Error(changed)
  if (model === route.model && effort === route.effort) return cfg
  // Only a saved pair or the live menu may override the chat default.
  // A translation-only choice cannot silently authorize an old chat.
  const preset = route.presets?.some((v) => v.model === model && v.effort === effort)
  const row = route.catalog?.items.find((m) => m.id === model)
  if (!preset && (!row || (effort && !row.effort?.includes(effort)))) throw Error(changed)
  return withModel(cfg, provider, preference)
}
module.exports = {
  binding,
  providers,
  restoreBindings,
  purposeLimits,
  restoreLimits,
  rotateBindings,
  modelSettings,
  sessionConfig,
  translationConfig,
}
