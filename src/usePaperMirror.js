import { useEffect, useState } from 'react'
import { call, useApp } from './ui'

// The Markdown file represents one paper, including its notes and highlights.
// The editor and the details dialog must never use a neighboring paper's status.
export function usePaperMirror(paper) {
  const { config } = useApp()
  const [received, set] = useState()
  const { vault } = config
  const enabled = config.mirror && !!paper
  useEffect(() => {
    if (!enabled) {
      set(undefined)
      return
    }
    let live = true,
      changed = false
    const off = window.pv.watch((e) => {
      if (live && e.type === 'mirror' && e.paper === paper) {
        changed = true
        set({ paper, vault, data: e })
      }
    })
    const first = (data) => {
      if (live && !changed) set({ paper, vault, data })
    }
    call('connect.mirrorPaper', { paper }).then(first, () => first({ state: 'offline' }))
    return () => {
      live = false
      off()
    }
  }, [paper, enabled, vault])
  return enabled && received?.paper === paper && received.vault === vault ? received.data : undefined
}
export function mirrorLabel(mirror, t) {
  return {
    pending: t('同步中', 'Syncing'),
    synced: mirror?.external ? t('含外部修改', 'External edits') : t('已同步', 'Synced'),
    conflict: t('有冲突', 'Conflict'),
    offline: t('离线', 'Offline'),
    missing: t('文件已移动', 'Missing'),
    paused: t('已暂停', 'Paused'),
  }[mirror?.state]
}
