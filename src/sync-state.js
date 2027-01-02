const names = {
  detected: ['已检测', 'Detected'],
  connected: ['仅连接', 'Connected only'],
  approval: ['待授权', 'Awaiting approval'],
  pending: ['待首次核对', 'First check pending'],
  syncing: ['正在同步', 'Syncing'],
  synced: ['已同步', 'Synced'],
  paused: ['已暂停', 'Paused'],
  offline: ['离线', 'Offline'],
  conflict: ['有冲突，待核对', 'Conflict to review'],
  review: ['待核对', 'Needs review'],
}
export const syncLabel = (code, t) => (code ? t(...names[code]) : '')
export const needsAttention = (code) =>
  ['approval', 'paused', 'offline', 'conflict', 'review'].includes(code)

export function zoteroState(value, collection, detected) {
  if (!collection) return detected ? 'detected' : ''
  const { phase, error, enabled, lastSuccess, stats } = value || {}
  if (phase === 'paused') return 'paused'
  if (phase === 'error') {
    if (['offline', 'storage'].includes(error)) return 'offline'
    if (['permission', 'secure'].includes(error)) return 'approval'
    return 'review'
  }
  if (collection.pending) return 'pending'
  if (phase === 'ready' || phase === 'authorizing') return 'approval'
  if (phase === 'running' || phase === 'previewing') return 'syncing'
  if (!enabled) return 'connected'
  if (stats?.count || value.count)
    return value.conflict || stats?.issues?.some((i) => i.choices?.length) ? 'conflict' : 'review'
  return lastSuccess > 0 ? 'synced' : 'pending'
}

export function vaultState(report, config) {
  if (!config.mirror) return config.vault ? 'connected' : ''
  const states = new Set(report?.items?.map((i) => i.state))
  if (report?.error || states.has('offline')) return 'offline'
  if (states.has('conflict')) return 'conflict'
  if (states.has('missing')) return 'review'
  if (states.has('paused')) return 'paused'
  if (states.has('pending')) return 'syncing'
  return report?.checked ? 'synced' : 'pending'
}
