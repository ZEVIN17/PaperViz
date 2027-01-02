'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { DatabaseSync } = require('node:sqlite')
const { atomic } = require('../store.cjs')
const { transport, storageID, check } = require('./zotero-transfer.cjs')
const { catalog } = require('./zotero-catalog.cjs')
const { reconcile, fingerprint } = require('./zotero-reconcile.cjs')

// A separate, local journal keeps source identities and deletion fences out
// of exported books, restores, and the renderer's general settings channel.
function openJournal(file) {
  const db = new DatabaseSync(file)
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS sync (k TEXT PRIMARY KEY, v TEXT)')
  const get = db.prepare('SELECT v FROM sync WHERE k=?')
  const set = db.prepare('INSERT OR REPLACE INTO sync VALUES (?,?)')
  const cache = new Map()
  return {
    get(k) {
      if (!cache.has(k)) cache.set(k, JSON.parse(get.get(k)?.v || 'null'))
      return cache.get(k)
    },
    put(k, v) {
      const value = JSON.stringify(v)
      if (JSON.stringify(cache.get(k)) !== value) set.run(k, value)
      cache.set(k, v)
    },
    close() {
      db.close()
    },
  }
}
const safeCodes = new Set([
  'scope',
  'permission',
  'quota',
  'busy',
  'request',
  'offline',
  'changed',
  'storage',
  'upload',
  'destination',
  'isolated',
  'secure',
  'missing',
  'ENOSPC',
])
function createSync({ root, config, electron, request, store, collections, send, notify }) {
  const file = path.join(root, 'zotero-sync.json')
  // A suggestion is a short-lived capability, never a renderer-supplied path.
  let recommendation
  async function suggest() {
    recommendation = null
    const home = process.env.PV_HOME ? path.dirname(root) : electron.app?.getPath('home')
    if (!home || !config().collection) return null
    const expected = identity()
    const collection = config().collection
    const accept = async (dir) => {
      const base = path.dirname(dir)
      if (
        !path.isAbsolute(dir) ||
        /^[\\/]{2}/.test(dir) ||
        !(await fs.promises.lstat(base)).isDirectory() ||
        !(await fs.promises.lstat(path.join(base, 'zotero.sqlite'))).isFile() ||
        (await fs.promises.realpath(dir)) !== dir
      )
        return null
      const id = await storageID(dir)
      if (closed || expected !== identity()) return null
      const ticket = randomUUID()
      recommendation = { ticket, dir, id, scope: expected, until: Date.now() + 600000 }
      return { ticket, dir }
    }
    // A custom data directory is only a suggestion. Require a stored PDF in
    // this collection, the exact key/filename, a local path and a sibling DB.
    if (collection.server && !collection.pending && (request || !process.env.PV_HOME)) {
      try {
        const client = transport({
          collection,
          request,
          guard: () => check(!closed && identity() === expected, 'scope'),
          signal: AbortSignal.timeout(3500),
        })
        await client.root()
        const { value: rows } = await client.api(
          'collections/' +
            require('./zotero.cjs').keyOf(collection.key) +
            '/items?itemType=attachment&limit=10',
        )
        for (const r of rows.slice(0, 10)) {
          if (
            !['imported_url', 'imported_file'].includes(r.data.linkMode) ||
            r.data.contentType !== 'application/pdf' ||
            !r.data.filename
          )
            continue
          const file = require('./zotero-file.cjs').candidate(
            (
              await client.api('items/' + require('./zotero.cjs').keyOf(r.key) + '/file/view/url', {
                text: true,
              })
            ).value,
          )
          if (
            !file ||
            path.basename(file) !== r.data.filename ||
            path.basename(path.dirname(file)) !== r.key
          )
            continue
          const option = await accept(path.dirname(path.dirname(file)))
          if (option) return option
        }
      } catch {}
    }
    try {
      return await accept(path.join(home, 'Zotero', 'storage'))
    } catch {
      return null
    }
  }
  const identity = () => {
    const c = config().collection
    return fingerprint([store.root, store.databaseIdentity, c?.user, c?.server, c?.key, c?.parent])
  }
  let active,
    plan,
    expiry,
    timer,
    controller,
    journal,
    closed = false,
    cache = {},
    dirty = true,
    backoff = 0,
    last = 0,
    epoch = 0
  let phase = 'off',
    error = '',
    stats = null,
    lastSuccess = 0,
    needsRefresh = false
  const decisions = new Map(),
    owners = new Map()
  const safe = electron.safeStorage
  const secure = () =>
    check(safe?.isEncryptionAvailable() && safe.getSelectedStorageBackend?.() !== 'basic_text', 'secure')
  function status({ offset = 0 } = {}) {
    const start = Number.isSafeInteger(offset) && offset >= 0 ? offset : 0
    return {
      enabled: !!active,
      phase,
      error,
      lastSuccess,
      folders: (plan?.scope || active)?.folders,
      mode: (plan?.scope || active)?.mode || 'sync',
      range: (plan?.scope || active)?.range || 'all',
      shareNotes: !!(plan?.scope || active)?.shareNotes,
      deletions: !!(plan?.scope || active)?.deletions,
      web: !!config().collection && !config().collection.server,
      ticket: plan?.ticket,
      directory: (plan?.scope || active)?.storage?.dir,
      stats: stats && {
        ...stats,
        issues: stats.issues.slice(start, start + 25),
        count: stats.issues.length,
      },
    }
  }
  function publish() {
    if (!closed)
      send?.({
        type: 'zoteroSync',
        error,
        lastSuccess,
        conflict: !!stats?.issues.some((i) => i.choices?.length),
        phase,
        count: stats?.issues.length || 0,
        enabled: !!active,
        refresh: needsRefresh,
      })
    needsRefresh = false
  }
  function schedule(delay) {
    clearTimeout(timer)
    // Only the local connector may poll. Web transfers require a user action.
    if (active && config().collection?.server && !closed && !controller)
      timer = setTimeout(() => run().catch(() => {}), delay).unref()
  }
  function stop(forget = true, nextPhase = 'off') {
    if (forget && fs.existsSync(file)) fs.unlinkSync(file)
    clearTimeout(timer)
    clearTimeout(expiry)
    controller?.abort()
    controller = null
    epoch++
    journal?.close()
    journal = null
    active = plan = stats = recommendation = null
    cache = {}
    dirty = true
    backoff = last = lastSuccess = 0
    decisions.clear()
    owners.clear()
    phase = nextPhase
    error = ''
    publish()
    return status()
  }
  function pause() {
    if (!active) return status()
    atomic(file, JSON.stringify({ ...active, paused: true }))
    stop(false, 'paused')
    return status()
  }
  function failed(e) {
    error = safeCodes.has(e.code) ? e.code : 'request'
    phase = 'error'
    dirty = true
    cache = {}
    backoff = Math.max(Math.min(300000, backoff ? backoff * 2 : 8000), (e.wait || 0) * 1000)
  }
  async function run(action = 'sync', data = {}) {
    if (controller) return status()
    const preview = action === 'preview',
      enable = action === 'enable'
    if (preview) {
      check(!active && phase !== 'paused' && data.allow === true)
      check(data.mode === undefined || ['manage', 'sync'].includes(data.mode), 'scope')
      check(data.range === undefined || ['all', 'collection'].includes(data.range), 'scope')
      if (data.mode === 'manage')
        check(
          ['deletions', 'shareNotes'].every((k) => data[k] === undefined || typeof data[k] === 'boolean'),
          'scope',
        )
    } else if (enable)
      check(
        !active &&
          data.allow === true &&
          plan?.ticket &&
          plan.ticket === data.ticket &&
          plan.expires > Date.now(),
      )
    else check(active)
    const collection = config().collection
    if (!collection || collection.pending || !store?.db) {
      failed({ code: 'scope' })
      publish()
      return status()
    }
    const id = identity()
    const scope = preview
      ? {
          id,
          folders: data.folders === true,
          ...(data.range === 'collection' && { range: 'collection' }),
          ...(data.mode === 'manage' && {
            mode: 'manage',
            grant: randomUUID(),
            shareNotes: data.shareNotes === true,
            deletions: data.deletions === true,
          }),
        }
      : enable
        ? plan.scope
        : active
    if (enable && scope.mode === 'manage') check(data.manage === true, 'permission')
    if (scope.id !== id) {
      failed({ code: 'scope' })
      publish()
      return status()
    }
    clearTimeout(timer)
    controller = new AbortController()
    const signal = controller.signal
    const guard = () => {
      signal.throwIfAborted()
      check(
        !closed &&
          id === identity() &&
          config().collection?.name === collection.name &&
          !config().collection.pending,
        'scope',
      )
    }
    const start = epoch
    let time = 0,
      quiet = false
    try {
      if (preview) {
        clearTimeout(expiry)
        plan = null
        stats = null
        if (data.suggestion) {
          const selected = recommendation
          recommendation = null
          check(
            selected &&
              selected.ticket === data.suggestion &&
              selected.scope === id &&
              selected.until > Date.now() &&
              selected.id === (await storageID(selected.dir)),
            'storage',
          )
          guard()
          scope.storage = { dir: selected.dir, id: selected.id }
        } else {
          const result = await electron.dialog.showOpenDialog({
            title: '选择 Zotero 数据目录中的 storage 文件夹 · Select the Zotero storage folder',
            properties: ['openDirectory'],
          })
          guard()
          if (result.canceled) {
            phase = 'off'
            return status()
          }
          const dir = await fs.promises.realpath(result.filePaths[0])
          scope.storage = { dir, id: await storageID(dir) }
        }
      }
      phase = preview ? 'previewing' : enable ? 'authorizing' : 'running'
      error = ''
      if (preview || enable || dirty) publish()
      if (!collection.server || preview || enable || dirty) {
        try {
          await collections.verify()
        } catch {
          throw Object.assign(Error('Zotero'), { code: 'offline' })
        }
        guard()
      }
      const web = !collection.server
      const waiting = stats?.issues.some((i) => ['waiting', 'missing', 'storage'].includes(i.code))
      const poll = !preview && !enable && !dirty && (!waiting || Date.now() - last < 60000)
      if (poll && !web) {
        // The cheap path doesn't need to open the keychain, touch PDFs or
        // invalidate any renderer state.
        const probe = transport({ collection, request, guard, signal })
        const { version } = await probe.api('collections?limit=1')
        if (!dirty && version === cache.version) {
          phase = 'idle'
          backoff = 0
          quiet = true
          return status()
        }
      }
      let secret
      if (!preview) {
        secure()
        secret = enable ? plan.secret : safe.decryptString(Buffer.from(active.secret, 'base64'))
      } else if (web) secret = data.webKey
      const client = transport({ collection, request, guard, signal, storage: scope.storage, secret })
      if (poll && web) {
        const { version } = await client.api('collections?limit=1')
        if (version === cache.version) {
          phase = 'idle'
          backoff = 0
          return status()
        }
      }
      await client.root()
      if (!preview) check((await storageID(scope.storage.dir)) === scope.storage.id, 'storage')
      if (enable) {
        if (!web) secret = await client.authorize()
        guard()
        const next = { ...scope, secret: safe.encryptString(secret).toString('base64') }
        atomic(file, JSON.stringify(next))
        active = next
        clearTimeout(expiry)
        plan = null
      }
      guard()
      journal ??= openJournal(path.join(root, 'zotero-' + id + '.sqlite'))
      await catalog(
        client,
        collection,
        cache,
        !preview && scope.mode === 'manage' && scope.shareNotes && scope,
      )
      guard()
      phase = preview ? 'previewing' : 'running'
      stats = await reconcile({
        store,
        client,
        collection,
        scope,
        cache,
        signal,
        journal,
        preview,
        guard,
        decisions,
        incremental: action === 'sync' && !data.force && lastSuccess > 0,
        changed: (paper) => {
          needsRefresh = true
          notify(paper || null)
        },
        progress: (s) => {
          if (Date.now() - time > 350) {
            stats = s
            publish()
            time = Date.now()
          }
        },
      })
      guard()
      if (preview) {
        plan = { ticket: randomUUID(), scope, secret, expires: Date.now() + 600000 }
        expiry = setTimeout(() => {
          plan = null
          if (!controller && !active) {
            phase = 'off'
            stats = null
            publish()
          }
        }, 600000).unref()
        phase = 'ready'
      } else {
        lastSuccess = last = Date.now()
        dirty = start !== epoch
        // A paper may need a second, independent decision (e.g. a folder
        // conflict after metadata review). Keep the first only while pending.
        const pending = new Set(stats.issues.map((i) => i.id))
        for (const [ticket, owner] of owners)
          if (!pending.has(owner)) {
            decisions.delete(ticket)
            owners.delete(ticket)
          }
        phase = 'idle'
      }
      backoff = 0
    } catch (e) {
      if (!signal.aborted) failed(e)
    } finally {
      if (!signal.aborted) {
        controller = null
        if (!quiet) publish()
        if (!['permission', 'secure', 'scope', 'quota'].includes(error))
          schedule(backoff || (dirty ? 1200 : 6500))
      }
    }
    return status()
  }
  let approvedDelete
  async function confirmTrash(ids, zh) {
    approvedDelete = null
    if (!active?.deletions || !journal || !Array.isArray(ids)) return true
    const targets = ids.flatMap((id) => {
      const bound = journal.get('p:' + id)?.bound
      if (!bound || bound.grant !== active.grant) return []
      return [{ id, bound, title: store.item(id)?.title || '' }]
    })
    const shared = targets.filter((t) => t.bound.external.length || t.bound.companion)
    if (!shared.length) return true
    const before = active
    const single = shared.length === 1 && ids.length === 1
    const labels = shared
      .flatMap((t) => t.bound.names)
      .slice(0, 6)
      .map((n) => n.replace(/[\r\n]/g, ' ').slice(0, 80))
    const message = zh ? '这篇论文还关联其他资料。' : 'This paper is also used elsewhere.'
    const action = await electron.dialog.showMessageBox({
      type: 'question',
      title: 'PaperViz · Zotero',
      defaultId: 0,
      cancelId: 1,
      message: single ? message : zh ? '保留其他集合和附件？' : 'Keep other collections and attachments?',
      detail:
        (single ? shared[0].title.slice(0, 90) + '\n' : '') +
        labels.join(' · ') +
        '\n' +
        (zh
          ? '默认只移出关联集合，保留其他资料。'
          : 'By default, only the link to this collection is removed.'),
      buttons: zh
        ? ['仅移出关联集合', '取消', ...(single ? ['整条移入 Zotero 废纸篓'] : [])]
        : ['Remove from collection', 'Cancel', ...(single ? ['Trash entire Zotero item'] : [])],
    })
    if (closed || before !== active || action.response === 1) return false
    if (single && action.response === 2) {
      const second = await electron.dialog.showMessageBox({
        type: 'warning',
        defaultId: 1,
        cancelId: 1,
        title: 'Zotero',
        message: zh
          ? '所有集合中的这条文献及其附件、笔记都会移入废纸篓。'
          : 'Trash this item, its files and notes in every collection?',
        buttons: zh ? ['移入废纸篓', '取消'] : ['Move to trash', 'Cancel'],
      })
      if (second.response !== 0 || closed || before !== active) return false
      const { id, bound } = shared[0]
      approvedDelete = { id, grant: active.grant, snapshot: require('./zotero-life.cjs').signature(bound) }
    }
    return true
  }
  async function invoke({ action, ...data }) {
    if (action === 'suggest') return suggest()
    if (action === 'status') return status(data)
    if (action === 'discard') return plan && !active && phase === 'ready' ? stop(false) : status()
    if (action === 'stop') return stop()
    if (action === 'pause') return pause()
    if (action === 'resume') {
      check(!controller && !active && phase === 'paused')
      if (data.localOnly) check(config().collection?.server, 'scope')
      const state = JSON.parse(fs.readFileSync(file, 'utf8'))
      check(state.id === identity())
      const resumed = { ...state, paused: false }
      atomic(file, JSON.stringify(resumed))
      active = resumed
      return run()
    }
    if (action === 'resolve') {
      check(
        !controller &&
          active &&
          stats?.issues.some((i) => i.ticket === data.ticket && i.choices.includes(data.choice)),
      )
      owners.set(data.ticket, stats.issues.find((i) => i.ticket === data.ticket).id)
      decisions.set(data.ticket, data.choice)
      dirty = true
      return run('sync', { force: true })
    }
    check(['preview', 'enable', 'sync'].includes(action))
    if (action === 'sync') {
      if (controller) {
        epoch++
        return status()
      }
      dirty = true
    }
    return run(action, action === 'sync' ? { force: true } : data)
  }
  if (store?.db && fs.existsSync(file)) {
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (saved.id === identity() && config().collection) {
        if (saved.paused) phase = 'paused'
        else {
          active = saved
          phase = 'idle'
          schedule(3000)
        }
      }
    } catch {
      failed({ code: 'secure' })
    }
  }
  return {
    invoke,
    confirmTrash,
    stop,
    close() {
      closed = true
      stop(false)
    },
    changed(op, data) {
      if (!active) return
      if (op === 'organize' && data.action === 'trash') {
        if (
          approvedDelete &&
          data.ids?.includes(approvedDelete.id) &&
          approvedDelete.grant === active.grant
        )
          journal?.put('all:' + approvedDelete.id, {
            ...approvedDelete,
            when: store.item(approvedDelete.id)?.deleted,
          })
        approvedDelete = null
      }
      if (
        [
          'import',
          'connect.attachment',
          'connect.collectionAdd',
          'restore',
          'organize',
          'removeFolder',
          'purge',
          'connect.zoteroApply',
        ].includes(op) ||
        (active.shareNotes && op === 'save' && ['marks', 'note'].includes(data.kind)) ||
        (op === 'setting' && data.key === 'folders') ||
        (op === 'patch' &&
          (data.patch?.title !== undefined ||
            data.patch?.author !== undefined ||
            data.patch?.deleted !== undefined ||
            data.patch?.metadata?.folder !== undefined ||
            data.patch?.metadata?.bibliography))
      ) {
        epoch++
        dirty = true
        if (!config().collection?.server && phase === 'idle') {
          lastSuccess = 0
          publish()
        }
        if (!['permission', 'scope', 'quota', 'secure'].includes(error)) schedule(backoff || 1800)
      }
    },
  }
}
module.exports = { createSync }
