'use strict'
const { createHash, randomUUID } = require('node:crypto')
const { native } = require('./detect.cjs')
const providers = [...native, 'api', 'local']
const changed =
  '连接已变更，请为此会话重新选择模型 · Connection changed. Choose a model for this chat again.'

// A chat can remember which authorized connection it used, never how to access it.
// Old installations get a stable local marker until the first explicit change.
function binding(cfg, provider, cwd) {
  return createHash('sha256')
    .update(JSON.stringify([cwd || '', provider, cfg[provider]?.base, cfg.bindings?.[provider]]))
    .digest('hex')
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
          : before.base !== after.base ||
            before.secret !== after.secret ||
            Boolean(before.model) !== Boolean(after.model)
    if (changed) bindings[kind] = randomUUID()
  }
  return bindings
}
function sessionConfig(cfg, route, preference) {
  const { provider, model, effort } = preference
  if (
    !route.ready ||
    preference.binding !== route.binding ||
    typeof model !== 'string' ||
    typeof effort !== 'string' ||
    model.length > 512 ||
    effort.length > 80 ||
    /[\x00-\x1f]/.test(model + effort) ||
    model.startsWith('-') ||
    effort.startsWith('-')
  )
    throw Error(changed)
  if (model === route.model && effort === route.effort) return cfg
  // A stored model name is not a new authorization. Only the live model menu
  // may override saved defaults. Never accept a URL, key or permission here.
  const row = route.catalog?.items.find((m) => m.id === model)
  if (!row || (effort && !row.effort?.includes(effort))) throw Error(changed)
  return {
    ...cfg,
    choices: { ...cfg.choices, [provider]: { ...cfg.choices?.[provider], model, effort } },
    ...(!native.includes(provider) && { [provider]: { ...cfg[provider], model } }),
  }
}
module.exports = { binding, providers, restoreBindings, rotateBindings, sessionConfig }
