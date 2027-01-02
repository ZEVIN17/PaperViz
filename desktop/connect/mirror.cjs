'use strict'
const path = require('node:path')
const { Worker } = require('node:worker_threads')
const { initialize, blocked } = require('./mirror-files.cjs')

function createMirror({ store, root, config, set, send }) {
  const library = store && path.join(store.root, 'library.sqlite')
  let worker,
    warming,
    cancelled,
    retry,
    wake,
    sequence = 0,
    session = 0,
    full = false,
    delay = 5000,
    firstChange = 0
  const pending = new Set(),
    requests = new Map(),
    status = new Map()
  const enabled = () => Boolean(library && config().vault && config().mirror?.key)
  const off = () => ({ state: 'off', note: '', updatedAt: 0, external: false })
  const paperStatus = (paper) => (enabled() ? status.get(paper) || off() : off())
  let error = '',
    checked = false
  const overview = () => ({
    active: enabled(),
    checked,
    error,
    items: [...status.values()]
      .filter((item) => item.state !== 'off')
      .sort((a, b) => {
        const order = { conflict: 0, missing: 1, offline: 2, paused: 3, pending: 4, synced: 5 }
        return order[a.state] - order[b.state] || b.updatedAt - a.updatedAt
      }),
  })
  function stopPreload() {
    const pending = warming
    warming = null
    pending?.terminate().catch(() => {})
  }
  function stop() {
    session++
    stopPreload()
    clearTimeout(wake)
    clearTimeout(retry)
    retry = wake = null
    if (cancelled) Atomics.store(new Int32Array(cancelled), 0, 1)
    if (worker) worker.postMessage({ op: 'close' })
    cancelled = worker = null
    firstChange = 0
    for (const request of requests.values()) request.reject(blocked())
    requests.clear()
    checked = false
    status.clear()
    pending.clear()
    error = ''
    full = false
  }
  function retryAfterFailure() {
    if (!enabled() || retry) return
    retry = setTimeout(() => {
      retry = null
      schedule(null, 0)
    }, delay)
    retry.unref()
    delay = Math.min(delay * 2, 300000)
  }
  function receive(item) {
    if (pending.has(item.paper)) return
    if (item.state === 'off') status.delete(item.paper)
    else status.set(item.paper, item)
    send?.({ type: 'mirror', ...item })
  }
  function start(preloaded) {
    if (!enabled()) throw blocked()
    if (worker) return
    const grant = config().mirror
    cancelled = new SharedArrayBuffer(4)
    const workerData = { library, root, vault: config().vault, grant, cancelled }
    const local = preloaded || new Worker(path.join(__dirname, 'mirror-worker.cjs'), { workerData })
    worker = local
    local.on('message', (event) => {
      if (local !== worker) return
      if (event.event) {
        receive(event.event)
      } else if (event.rescan) {
        if (Array.isArray(event.rescan)) {
          for (const paper of event.rescan) schedule(paper, 25)
        } else schedule(null, 25)
      } else {
        const req = requests.get(event.id)
        requests.delete(event.id)
        if (event.error) req?.reject(Error(event.error))
        else req?.resolve(event.result)
      }
    })
    function failed() {
      if (local !== worker) return
      stop()
      error = '同步服务已停止，将重试 · Sync worker stopped. Retrying.'
      retryAfterFailure()
    }
    local.on('error', failed)
    local.on('exit', failed)
    if (preloaded) local.postMessage(workerData)
  }
  function request(op, data = {}) {
    start()
    return new Promise((resolve, reject) => {
      const id = ++sequence
      requests.set(id, { resolve, reject })
      worker.postMessage({ ...data, op, id })
    })
  }
  async function sync(all = true, background = false) {
    clearTimeout(wake)
    wake = null
    const active = session
    const ack = [...pending]
    const papers = all || full ? null : ack
    firstChange = 0
    pending.clear()
    full = false
    if (!enabled()) return overview()
    try {
      const { settled, written, unchanged, retryNeeded } = await request('sync', { papers, ack })
      if (active !== session) return overview()
      const previousError = error
      error = ''
      for (const item of settled) if (status.get(item.paper)?.state === 'pending') receive(item)
      if (retryNeeded) retryAfterFailure()
      else if (!papers) {
        clearTimeout(retry)
        retry = null
        delay = 5000
      }
      const initial = !checked && !papers
      if (!papers) checked = true
      if (previousError || initial) send?.({ type: 'mirrorStatus' })
      if (!background) return { ...overview(), written, unchanged }
    } catch (e) {
      if (active === session && enabled()) {
        error =
          e.message === blocked().message
            ? e.message
            : '笔记目录不可用，已保留本机修改并安排重试 · Folder unavailable. Local edits are saved. Retrying.'
        for (const id of ack) receive({ ...paperStatus(id), paper: id, state: 'offline' })
        send?.({ type: 'mirrorStatus' })
        retryAfterFailure()
      }
      return overview()
    }
  }
  function schedule(paper, ms = 900) {
    if (!enabled()) return
    if (paper) {
      pending.add(paper)
      const item = paperStatus(paper)
      if (!['pending', 'paused', 'conflict', 'missing'].includes(item.state)) {
        const value = { ...item, paper, state: 'pending' }
        status.set(paper, value)
        send?.({ type: 'mirror', ...value })
      }
    } else full = true
    clearTimeout(wake)
    firstChange ||= Date.now()
    wake = setTimeout(() => sync(false, true), Math.max(0, Math.min(ms, 4000 - (Date.now() - firstChange))))
    wake.unref()
  }
  function changed(op, data, result) {
    if (!enabled()) return
    if (op === 'save' && ['note', 'marks'].includes(data.kind)) schedule(data.paper)
    else if (
      op === 'patch' &&
      (['title', 'subtitle', 'author', 'deleted'].some((k) => k in data.patch) ||
        ['folder', 'zotero'].some((k) => k in (data.patch.metadata || {})) ||
        (config().mirror.layout && data.patch.metadata?.page != null))
    )
      schedule(data.id)
    else if (op === 'purge' || op === 'organize') {
      for (const id of data.ids || [data.id]) schedule(id)
    } else if (op === 'restore' || op === 'removeFolder' || (op === 'setting' && data.key === 'folders'))
      schedule()
    else if (['guide', 'import', 'connect.attachment'].includes(op) && result?.id) schedule(result.id)
  }
  function preload() {
    // One empty worker at most, even when two settings windows overlap.
    // If startup fails, the normal first sync starts a fresh worker.
    if (worker || warming) return
    try {
      const local = new Worker(path.join(__dirname, 'mirror-start.cjs'), { workerData: { mirror: true } })
      warming = local
      local.unref()
      const release = () => {
        if (warming === local) warming = null
      }
      local.once('error', release)
      local.once('exit', release)
      return local
    } catch {}
  }
  async function authorize(vault, zh, layout, check, apply) {
    const pending = preload()
    try {
      const settings = await initialize(library, vault, zh, check, layout)
      check()
      apply(settings)
      const ready = pending && pending === warming
      if (ready) warming = null
      stop()
      if (ready) {
        pending.ref()
        start(pending)
      }
      schedule(null, 0)
    } finally {
      if (pending && pending === warming) stopPreload()
    }
  }
  async function activate({ vault, zh, layout, check, resetVault, manage }) {
    const current = session
    const guard = () => {
      if (session !== current) throw blocked()
      check()
    }
    await authorize(vault, zh, layout, guard, (settings) => {
      if (manage) settings.managed = require('node:crypto').randomUUID()
      set({ vault, note: config().vault === vault ? config().note : '', mirror: settings })
      resetVault()
    })
  }
  async function enable({ vault, zh, allow }) {
    if (allow !== true || !library || !vault || vault !== config().vault) throw blocked()
    const current = session
    const check = () => {
      if (session !== current || vault !== config().vault) throw blocked()
    }
    await authorize(vault, zh, undefined, check, (mirror) => set({ mirror }))
  }
  if (enabled()) schedule(null, 600)
  function summary() {
    const states = new Set()
    for (const item of status.values()) states.add(item.state)
    return { checked, error: !!error, items: [...states].map((state) => ({ state })) }
  }
  return { summary, changed, activate, enable, stop, overview, paperStatus, sync, request, enabled }
}
module.exports = { createMirror }
