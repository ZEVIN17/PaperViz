// Match the selected translation route, which can be different from the
// active chat. Never use a model's display name to infer where it runs.
export function translationService(config, t) {
  const provider = config.translation
  const selected = config.routes?.[provider]
  const expected = {
    provider,
    model: selected?.model ?? config.translationModel ?? '',
    effort: selected?.effort ?? config.translationEffort ?? '',
    base: selected?.base ?? config[provider]?.base,
    binding: selected?.binding,
  }
  const key = JSON.stringify(expected)
  if (!config.translationReady) return { key, expected, name: '', target: '', caution: '' }
  const name = provider === 'local' ? t('本机模型', 'Local model') : config.translationLabel || provider
  let address = ''
  if (provider === 'api' || provider === 'local') {
    try {
      // This label may be visible on screen during a presentation. Do not
      // display an account-specific path, query string or any credentials.
      address = new URL(expected.base).host
    } catch {}
  }
  const target = [address || name, expected.model].filter(Boolean).join(' · ')
  const caution =
    provider === 'local'
      ? t('本机服务可能转发请求。', 'The local service may forward requests.')
      : t('服务可能联网并计费。', 'Network access and charges may apply.')
  return { key, expected, name, target, caution }
}
