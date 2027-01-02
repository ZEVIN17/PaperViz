import { useEffect, useState } from 'react'
import { call } from './ui'
import { vaultState, zoteroState } from './sync-state'

export function useSyncState(config) {
  const [zotero, setZotero] = useState(null)
  const [vault, setVault] = useState(null)
  const [detected, setDetected] = useState(null)
  useEffect(() => {
    let live = true
    call('connect.libraries')
      .then((value) => {
        if (live) setDetected(value)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  useEffect(() => {
    let live = true,
      received = false,
      timer,
      sequence = 0
    setZotero(null)
    setVault(null)
    if (config.collection)
      call('connect.zoteroSync', { action: 'status' })
        .then((s) => {
          if (live && !received) setZotero(s)
        })
        .catch(() => {})
    function refresh() {
      if (!config.mirror) return
      const id = ++sequence
      call('connect.mirrorSummary')
        .then((v) => {
          if (live && sequence === id) setVault(v)
        })
        .catch(() => {})
    }
    refresh()
    const stop = window.pv.watch((event) => {
      if (event.type === 'zoteroSync') {
        received = true
        setZotero(event)
      }
      if ((event.type === 'mirror' || event.type === 'mirrorStatus') && !timer)
        timer = setTimeout(() => {
          timer = null
          refresh()
        }, 200)
    })
    return () => {
      live = false
      stop()
      clearTimeout(timer)
    }
  }, [config.collection?.key, config.collection?.pending, config.vault, config.mirror])
  return {
    detected,
    zoteroError: zotero?.error,
    zotero: zoteroState(zotero, config.collection, detected?.profile || detected?.zotero),
    vault: vaultState(vault, config) || (detected?.obsidian || detected?.vaults?.length ? 'detected' : ''),
  }
}
