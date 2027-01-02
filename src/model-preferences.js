// A draft belongs to one connection. Only the settings form can carry a key.
// Saved chat choices and conversation preferences never contain credentials.
export const customEndpoint = (kind) => kind === 'local' || kind === 'api'
export const sameChoice = (a, b) => a.model === b.model && (a.effort || '') === (b.effort || '')
const selection = (item) => ({ model: (item?.model || '').trim(), effort: item?.effort || '' })

export function modelDraft(config, kind) {
  const form = customEndpoint(kind) ? config[kind] : null
  const choice = config.choices?.[kind]
  return {
    ...(form && { base: form.base, protocol: form.protocol || 'openai', hasKey: form.hasKey }),
    model: form?.model ?? (choice?.model || config.routes?.[kind]?.model || ''),
    effort: choice?.effort || '',
    translation: config.translationChoices?.[kind] || null,
    presets: choice?.presets || [],
  }
}

export function changeConnection(draft, key, value) {
  const base = draft.base
  const protocol = draft.protocol || 'openai'
  // Only exchange untouched official defaults. A proxy URL is the user's choice.
  const official = { openai: 'https://api.openai.com/v1', anthropic: 'https://api.anthropic.com/v1' }
  return {
    ...draft,
    base: key === 'protocol' && base === official[protocol] ? official[value] : base,
    key: '',
    hasKey: false,
    model: key === 'key' ? draft.model : '',
    effort: '',
    translation: null,
    presets: [],
    [key]: value,
  }
}

export function endpointFields({ base, protocol, key }) {
  return { base, protocol: protocol || 'openai', ...(key !== undefined && { key }) }
}

export function changedConnection(config, kind, draft) {
  if (!customEndpoint(kind)) return false
  const prior = config[kind] || {}
  return (
    draft.base !== prior.base ||
    (draft.protocol || 'openai') !== (prior.protocol || 'openai') ||
    (kind === 'api' && draft.key !== undefined && !!(prior.hasKey || draft.key))
  )
}

export function modelPurpose(config, kind) {
  const chat = config.provider === kind && config.ready
  const translation = config.translation === kind && config.translationReady
  if (chat && !translation) return 'ask'
  if (translation && !chat) return 'translate'
  return 'both'
}

export function nextPreset(items, used) {
  const available = (item) => !used.some((entry) => sameChoice(entry, item))
  for (const { id } of items || []) {
    if (!used.some((entry) => entry.model === id)) return { model: id, effort: '' }
  }
  for (const { id, effort } of items || []) {
    for (const level of ['', ...(effort || [])]) {
      const item = { model: id, effort: level }
      if (available(item)) return item
    }
  }
}

export function modelUpdate(config, kind, use, draft) {
  const chat = use !== 'translate'
  const custom = customEndpoint(kind)
  const changed = changedConnection(config, kind, draft)
  const choice = selection(draft)
  const data = {}
  if (kind === 'codex') data.linked = true
  if (chat) data.provider = kind
  if (chat || !custom || changed) {
    const edits = chat
      ? { ...choice, enabled: true, presets: draft.presets.map(selection) }
      : custom
        ? { model: '', effort: '', presets: [] }
        : { enabled: true }
    data.choices = { [kind]: edits }
  }
  if (custom) {
    data[kind] = endpointFields(draft)
    if (chat || changed) data[kind].model = chat ? choice.model : ''
  }
  if (use !== 'ask') {
    data.translation = kind
    const translate = draft.translation?.model?.trim()
      ? draft.translation
      : !chat && choice.model
        ? choice
        : null
    data.translationChoices = { [kind]: translate ? selection(translate) : null }
  } else if (
    !changed &&
    config.translation === kind &&
    config.translationReady &&
    !config.translationChoices?.[kind] &&
    config.translationModel
  ) {
    // Changing chat only must not silently follow the new default on a shared connection.
    data.translationChoices = {
      [kind]: { model: config.translationModel, effort: config.translationEffort || '' },
    }
  }
  return data
}

export function availableChoice(live, pref, row, saved) {
  // ACP can reveal a non-default model's levels only after selecting it.
  // Only a previously saved pair can defer that check to the adapter.
  const deferred =
    saved &&
    ['dsh', 'agy', 'workbuddy', 'opencode'].includes(live.provider) &&
    row &&
    !row.default &&
    !row.effort?.length
  return !!(
    live?.ready &&
    live.binding &&
    (!live.catalog || !pref.model || customEndpoint(live.provider) || row) &&
    (!live.catalog || !pref.effort || row?.effort?.includes(pref.effort) || deferred) &&
    (saved || row)
  )
}

export function chatShortcuts(routes) {
  const shortcuts = []
  for (const route of Object.values(routes || {})) {
    if (!route.ready || !route.binding) continue
    const seen = new Set()
    const items = route.catalog?.items
    const models = new Map()
    if (items && route.presets?.length >= 8)
      for (const m of items) if (!models.has(m.id)) models.set(m.id, m)
    for (const choice of [route, ...(route.presets || [])]) {
      // Model IDs and effort values cannot contain a NUL on a saved route.
      const key = choice.model + '\0' + (choice.effort || '')
      if (!choice.model || seen.has(key)) continue
      seen.add(key)
      const row = models.size ? models.get(choice.model) : items?.find((m) => m.id === choice.model)
      shortcuts.push({
        available: availableChoice(route, choice, row, true),
        provider: route.provider,
        binding: route.binding,
        model: choice.model,
        label: row?.name || choice.model,
        effort: choice.effort || '',
      })
    }
  }
  return shortcuts
}
