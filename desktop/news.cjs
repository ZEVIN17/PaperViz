'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { atomic } = require('./store.cjs')
const { catalog, compare, prefix, releases, repo, visible } = require('./news-format.cjs')
const day = 86400000
const url = prefix + 'catalog.json'
const maxBytes = 65536

async function request(signal) {
  const response = await fetch(url, {
    signal,
    redirect: 'error',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  })
  if (response.status !== 200 || Number(response.headers.get('content-length')) > maxBytes) {
    await response.body?.cancel()
    throw Error('Catalog unavailable')
  }
  const chunks = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.length
    if (size > maxBytes) throw Error('Catalog too large')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

// Stored at device scope. Cached announcements and reads stay out of library backups.
function createNews({ home, current, send, open, load = request, now = Date.now, isolated = false }) {
  const file = path.join(home, 'inbox.json')
  let state = { read: [], presented: [], removed: [], checked: 0 },
    running,
    error = false,
    closed = false
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
    for (const field of ['read', 'presented', 'removed']) {
      if (Array.isArray(saved[field]))
        state[field] = saved[field].filter((id) => typeof id === 'string' && id.length <= 80).slice(-2048)
    }
    if (Number.isSafeInteger(saved.attempt) && saved.attempt <= now()) state.attempt = saved.attempt
    if (saved.cache) {
      state.cache = catalog(saved.cache)
      state.checked = Number.isSafeInteger(saved.checked) && saved.checked <= now() ? saved.checked : 0
      state.ignored = saved.ignored
      state.later = saved.later
    }
  } catch (e) {
    if (e.code !== 'ENOENT') error = true
  }
  const persist = (patch) => {
    const next = { ...state, ...patch }
    atomic(file, JSON.stringify(next))
    state = next
  }
  function status() {
    const { read, removed, checked, cache, ignored, later } = state
    const time = now()
    const fresh = checked && checked <= time && time - checked < 7 * day ? cache : null
    const version = fresh?.version
    const update =
      version && compare(version, current) > 0
        ? {
            id: 'release:' + version,
            version,
            downloads: fresh.downloads,
            highlights: fresh.highlights,
            ignored: ignored === version,
            later: later?.version === version && later.until > time ? later.until : 0,
          }
        : null
    const items = (fresh?.news.items || []).filter(
      (item) => !removed.includes('notice:' + item.id) && visible(item, current, time),
    )
    return {
      read,
      removed,
      checked,
      error,
      checking: !!running,
      items,
      update: update && !removed.includes(update.id) ? update : null,
      hasUpdate: !!update,
      stale: !!cache && !fresh,
      current,
    }
  }
  // Snapshot only cached public messages. Later arrivals can light up the
  // envelope, but must never open a dialog over the current reading session.
  function eligible() {
    const { update, items, read } = status()
    const ids = items.map((item) => 'notice:' + item.id)
    if (update && !update.later && !update.ignored) ids.unshift(update.id)
    return ids.filter((id) => !read.includes(id) && !state.presented.includes(id))
  }
  const atLaunch = new Set(eligible())
  const startup = () => eligible().filter((id) => atLaunch.has(id))
  function emit() {
    if (!closed) send({ type: 'inbox', value: status() })
  }
  let lastAttempt = state.attempt || 0
  async function check(manual = false) {
    if (
      closed ||
      running ||
      (!manual &&
        (isolated ||
          (state.checked && now() - state.checked < day) ||
          (lastAttempt && now() - lastAttempt < day)))
    )
      return
    lastAttempt = now()
    try {
      persist({ attempt: lastAttempt })
    } catch {
      /* Read-only profiles still allow a manual check. */
    }
    const task = (running = new AbortController())
    emit()
    try {
      const cache = catalog(await load(AbortSignal.any([task.signal, AbortSignal.timeout(12000)])))
      if (task.signal.aborted || running !== task) return
      if (
        state.cache &&
        (cache.news.revision < state.cache.news.revision ||
          (cache.news.revision === state.cache.news.revision &&
            JSON.stringify(cache.news.items) !== JSON.stringify(state.cache.news.items)))
      )
        throw Error('Stale catalog')
      persist({ cache, checked: now() })
      error = false
    } catch {
      if (!task.signal.aborted) error = true
    } finally {
      if (running === task) {
        running = null
        emit()
      }
    }
  }
  let stamp
  const timer = setInterval(() => {
    check()
    const { items, update, stale } = status()
    const next = JSON.stringify([items.map((i) => i.id), update?.later, stale])
    if (next !== stamp) {
      stamp = next
      emit()
    }
  }, 60000)
  timer.unref()
  const start = setTimeout(() => check(), 12000)
  start.unref()
  async function invoke({ action, id, version, ids }) {
    if (action === 'status') return status()
    if (action === 'check') await check(true)
    else if (action === 'history') await open(releases)
    else if (action === 'project') await open('https://github.com/' + repo)
    else if (action === 'presented') {
      if (!Array.isArray(ids) || ids.length > 25) throw Error('Invalid messages')
      const shown = startup().filter((key) => ids.includes(key))
      if (shown.length) persist({ presented: [...state.presented, ...shown].slice(-2048) })
    } else if (action === 'resolved' && ['zotero', 'vault'].includes(id)) {
      const keep = (key) => !key.startsWith('local:' + id + ':')
      const read = state.read.filter(keep)
      const removed = state.removed.filter(keep)
      if (read.length === state.read.length && removed.length === state.removed.length) return status()
      persist({ read, removed })
    } else if (action === 'undoDelete' && state.removed.includes(id)) {
      persist({
        removed: state.removed.filter((key) => key !== id),
        read: [...state.read.filter((key) => key !== id), id].slice(-2048),
      })
    } else {
      const { update, items, removed } = status()
      const available =
        typeof id === 'string' &&
        !removed.includes(id) &&
        (id === 'intro:' + current ||
          items.some((i) => 'notice:' + i.id === id) ||
          (update && !update.ignored && !update.later && update.id === id) ||
          /^local:(vault|zotero):(offline|review|approval|paused|conflict)$/.test(id))
      if (action === 'read' && available) {
        persist({ read: [...state.read.filter((x) => x !== id), id].slice(-2048) })
      } else if (action === 'delete' && available && state.read.includes(id)) {
        // Only the local notice disappears. Never touch a sync grant or the feed.
        persist({ removed: [...state.removed, id].slice(-2048) })
      } else if (update && update.version === version) {
        if (action === 'open') await open(releases + '/tag/' + require('./version-label.cjs').tag(version))
        else if (action === 'ignore') persist({ ignored: version, later: null })
        else if (action === 'later')
          persist({
            later: { version, until: now() + day },
            ignored: null,
            read: state.read.filter((x) => x !== update.id),
            presented: state.presented.filter((x) => x !== update.id),
          })
        else if (action === 'restore') persist({ later: null, ignored: null })
        else throw Error('Invalid action')
      } else throw Error('Message unavailable')
    }
    emit()
    return status()
  }
  return {
    startup,
    invoke,
    close() {
      closed = true
      clearTimeout(start)
      clearInterval(timer)
      running?.abort()
    },
  }
}
module.exports = { createNews, request, url }
