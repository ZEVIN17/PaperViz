'use strict'

// https://www.zotero.org/support/dev/web_api/v3/local_api
// https://www.zotero.org/support/dev/web_api/v3/write_requests
// Each write authorization covers one root collection or one explicitly
// selected citation. No editing, group endpoints, stored keys or redirects.
const { randomUUID } = require('node:crypto')
const { keyOf, serverId } = require('./zotero.cjs')
const local = 'http://127.0.0.1:23119/api/'
const cloud = 'https://api.zotero.org/'
const offline = '请启动 Zotero 后重新检测 · Start Zotero and check again.'
const denied =
  '未获授权。请在 Zotero 设置 → 高级中允许本机通信 · Allow local access in Zotero Settings → Advanced.'
const changed =
  '文库或集合已变化。请重新检测并选择 · Library or collection changed. Check again and choose.'
const cancelled =
  '已停止。已创建的集合会保留，重试将先核对 · Stopped. Any collection already created is kept. Retry checks first.'
const badKey =
  '请使用本机同一账户的个人文库读写密钥 · Use a personal library key with read and write access for the same signed-in account.'
const duplicate = '发现多个同名集合，请手动选择 · Several collections have this name. Choose one.'
const uncertain = '集合尚未核实。请刷新后重试 · Collection unverified. Refresh and try again.'
const validUser = (value) => Number.isSafeInteger(value) && value > 0
const number = (s) => (/^\d+$/.test(s) && Number.isSafeInteger(+s) ? +s : null)
const matching = (row) => !row.parent && row.name.trim().toLowerCase() === 'paperviz'

function parse(row) {
  if (
    !row ||
    row.library?.type !== 'user' ||
    (row.library.id && !validUser(row.library.id)) ||
    !row.data ||
    row.data.deleted ||
    (row.data.key && row.data.key !== row.key) ||
    typeof row.data.name !== 'string' ||
    !row.data.name.trim() ||
    row.data.name.length > 2048
  )
    throw Error(changed)
  return {
    key: keyOf(row.key),
    name: row.data.name,
    parent: row.data.parentCollection ? keyOf(row.data.parentCollection) : '',
    user: row.library.id || 0,
  }
}
function restoreCollection(value) {
  try {
    if (
      !value ||
      typeof value.name !== 'string' ||
      !value.name.trim() ||
      value.name.length > 2048 ||
      (value.user !== 0 && !validUser(value.user))
    )
      return null
    return {
      key: keyOf(value.key),
      name: value.name,
      parent: value.parent ? keyOf(value.parent) : '',
      user: value.user,
      server: serverId(value.server),
      pending: value.pending === true,
    }
  } catch {
    return null
  }
}

function createCollections({ request, config, set, electron, store, changed: notify }) {
  const call = request || fetch
  const tickets = new Map()
  let session = new AbortController(),
    operation
  function reset() {
    session.abort()
    session = new AbortController()
    tickets.clear()
    operation = null
  }
  const guard = (signal) => {
    if (signal.aborted) throw Error(cancelled)
  }
  async function api(url, signal, { server, key, data, version, timeout = 8000 } = {}) {
    guard(signal)
    const web = url.startsWith(cloud)
    // An isolated reader must never fall through to a real profile, even
    // if the host's Zotero happens to be listening on the default port.
    if (process.env.PV_HOME && !request) throw Error(offline)
    const authorizing = url === local + 'local/authorize'
    const writing = !!data && !authorizing
    const headers = { 'Zotero-API-Version': '3' }
    if (server) headers['Zotero-Server-ID'] = serverId(server)
    if (key) headers['Zotero-API-Key'] = key
    if (writing) {
      if (!Number.isSafeInteger(version) || version < 0 || !key || (!web && !server)) throw Error(changed)
      headers['If-Unmodified-Since-Version'] = String(version)
    }
    if (data) headers['Content-Type'] = 'application/json'
    let response
    try {
      response = await call(url, {
        method: data ? 'POST' : 'GET',
        headers,
        ...(data && { body: JSON.stringify(data) }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
        redirect: 'error',
      })
    } catch {
      guard(signal)
      throw Error(writing || web ? uncertain : offline)
    }
    guard(signal)
    const current = serverId(response.headers.get('Zotero-Server-ID'))
    if (response.status === 401 || response.status === 403)
      throw Error(
        web ? badKey : data ? '未获 Zotero 写入授权 · Zotero did not grant write access.' : denied,
      )
    if (response.status === 429) throw Error('请求频繁，请稍后重试 · Too many requests. Retry later.')
    if (response.status === 400 && !web && /users\/[1-9]/.test(url)) throw Error(badKey)
    if ([404, 409, 412, 428].includes(response.status) || (server && server !== current))
      throw Error(changed)
    if (!response.ok || response.headers.get('Zotero-API-Version') !== '3') throw Error(uncertain)
    let result
    try {
      result = await response.json()
    } catch {
      guard(signal)
      throw Error(uncertain)
    }
    guard(signal)
    return {
      result,
      server: current,
      version: number(response.headers.get('Last-Modified-Version')),
      total: number(response.headers.get('Total-Results')),
    }
  }
  async function catalog(signal, server = '', user = 0, key = '') {
    const items = [],
      seen = new Set()
    const url = (key ? cloud : local) + 'users/' + user + '/collections'
    let version,
      total,
      id = user
    do {
      const page = await api(url + '?limit=100&start=' + items.length, signal, { server, key })
      if (
        (items.length && (page.version !== version || page.total !== total || page.server !== server)) ||
        !Array.isArray(page.result) ||
        page.total == null ||
        page.total > 50000 ||
        (!page.result.length && page.total)
      )
        throw Error(changed)
      server = page.server
      version = page.version
      total = page.total
      for (const raw of page.result) {
        const row = parse(raw)
        if (seen.has(row.key) || (id && row.user !== id)) throw Error(changed)
        id = row.user
        seen.add(row.key)
        items.push(row)
      }
    } while (items.length < total)
    if (items.length !== total) throw Error(changed)
    return { items, server, user: id, version, url }
  }
  async function plan() {
    const signal = session.signal
    const { items, server, user, version } = await catalog(signal)
    guard(signal)
    const saved = config().collection
    const same = saved && (!saved.server || saved.server === server) && (!saved.user || user === saved.user)
    const previous = same && items.find((row) => row.key === saved.key)
    const matches = items.filter(matching)
    // A renamed existing collection wins over a new one with the old name.
    const suggested = previous || (!saved && matches.length === 1 ? matches[0] : null)
    const ticket = randomUUID()
    if (tickets.size >= 6) tickets.delete(tickets.keys().next().value)
    tickets.set(ticket, { server, user, items, expires: Date.now() + 600000 })
    return {
      ticket,
      items,
      suggested: suggested?.key || '',
      missing: !!saved && !previous,
      ambiguous: !previous && matches.length > 1,
      canCreate: !saved && !matches.length && !!server && version !== null,
      webOption: !saved && !matches.length && !server,
    }
  }
  async function account(snapshot, signal, webKey, creating) {
    if (snapshot.server || typeof webKey !== 'string' || !/^[a-zA-Z0-9]{20,64}$/.test(webKey))
      throw Error(badKey)
    const { result } = await api(cloud + 'keys/current', signal, { key: webKey })
    const user = result?.userID
    if (
      !validUser(user) ||
      result.access?.user?.library !== true ||
      result.access.user.write !== true ||
      (snapshot.user && snapshot.user !== user)
    )
      throw Error(badKey)
    // Zotero 7–9 allows an explicit user ID only for the currently signed-in
    // account. Verify this even with an empty local library.
    const localRows = await catalog(signal, '', user)
    if (localRows.server || (creating && localRows.items.some(matching))) throw Error(changed)
    return catalog(signal, '', user, webKey)
  }
  async function authorize(snapshot, signal) {
    if (!snapshot.server || snapshot.version === null) throw Error(changed)
    const { result } = await api(local + 'local/authorize', signal, {
      server: snapshot.server,
      data: { appName: 'PaperViz' },
      timeout: 120000,
    })
    if (typeof result?.key !== 'string' || !/^[a-zA-Z0-9_-]{32}$/.test(result.key)) throw Error(denied)
    return result.key
  }
  async function createOrReuse(snapshot, signal, webKey) {
    const web = !!webKey
    const target = web ? await account(snapshot, signal, webKey, true) : snapshot
    const matches = target.items.filter(matching)
    if (matches.length > 1) throw Error(duplicate)
    if (matches.length) return { ...matches[0], server: '', pending: true }
    const key = webKey || (await authorize(target, signal))
    const { result } = await api(target.url, signal, {
      server: target.server,
      key,
      version: target.version,
      data: [{ name: 'PaperViz', parentCollection: false }],
    })
    if (!result || Object.keys(result.failed || {}).length) throw Error(uncertain)
    const created = keyOf(result.successful?.[0]?.key || result.success?.[0])
    const { result: row } = await api(target.url + '/' + created, signal, {
      server: target.server,
      ...(web && { key }),
    })
    const verified = parse(row)
    if (verified.key !== created || !matching(verified) || (target.user && verified.user !== target.user))
      throw Error(uncertain)
    return { ...verified, server: target.server, pending: web }
  }
  async function connect({ ticket, existing, allow, create, webKey }) {
    const preview = tickets.get(ticket)
    if (allow !== true || !preview || preview.expires < Date.now() || operation) throw Error(changed)
    tickets.delete(ticket)
    const controller = new AbortController()
    operation = { ticket, controller }
    const signal = AbortSignal.any([session.signal, controller.signal])
    try {
      const current = await catalog(signal, preview.server)
      if (current.server !== preview.server || current.user !== preview.user) throw Error(changed)
      let selected
      if (existing) {
        const prior = preview.items.find((row) => row.key === existing)
        const row = current.items.find((row) => row.key === existing)
        if (!prior || !row || prior.name !== row.name || prior.parent !== row.parent) throw Error(changed)
        selected = { ...row, server: current.server, pending: false }
      } else {
        if (create !== true || config().collection || preview.items.some(matching)) throw Error(changed)
        const matches = current.items.filter(matching)
        if (matches.length > 1) throw Error(duplicate)
        selected = matches.length
          ? { ...matches[0], server: current.server, pending: false }
          : await createOrReuse(current, signal, webKey)
      }
      guard(signal)
      set({ collection: selected })
      reset()
    } finally {
      if (operation?.controller === controller) operation = null
    }
  }
  async function verify() {
    const item = config().collection
    if (!item) throw Error(changed)
    const signal = session.signal
    const { result, server } = await api(local + 'users/0/collections/' + keyOf(item.key), signal, {
      server: item.server,
    })
    guard(signal)
    const row = parse(result)
    if (
      row.key !== item.key ||
      (item.user && row.user !== item.user) ||
      (!item.user && !item.server && item.name !== row.name)
    )
      throw Error(changed)
    if (item.pending || item.name !== row.name || item.parent !== row.parent || item.server !== server)
      set({ collection: { ...row, server, pending: false } })
    return { key: row.key, server }
  }
  // Send exactly one selected local citation. Never attach a file or edit an
  // existing item. A stable tag allows recovery after a lost POST reply.
  async function add({ paper, title, author, collection, ticket, allow, webKey }) {
    const saved = config().collection
    if (
      !saved ||
      saved.pending ||
      operation ||
      allow !== true ||
      !ticket ||
      collection !== saved.key ||
      typeof paper !== 'string' ||
      !/^[a-f0-9]{64}$/.test(paper)
    )
      throw Error(changed)
    const controller = new AbortController()
    const signal = AbortSignal.any([session.signal, controller.signal])
    operation = { ticket, controller }
    const check = () => {
      guard(signal)
      const row = store.item(paper)
      if (
        !row ||
        row.deleted ||
        row.metadata.guide ||
        row.metadata.zotero ||
        row.metadata.zoteroCitation ||
        !row.title ||
        row.title !== title ||
        row.author !== author ||
        config().collection !== saved
      )
        throw Error(changed)
    }
    try {
      check()
      const snapshot = await catalog(signal, saved.server)
      if (snapshot.server !== saved.server || (saved.user && saved.user !== snapshot.user))
        throw Error(changed)
      const target = saved.server ? snapshot : await account(snapshot, signal, webKey, false)
      for (const library of [snapshot, target]) {
        const current = library.items.find((item) => item.key === collection)
        if (!current || current.name !== saved.name || current.parent !== saved.parent) throw Error(changed)
      }
      const web = !saved.server
      const auth = web ? { key: webKey } : { server: saved.server }
      const items = target.url.replace(/collections$/, 'items')
      const link = 'paperviz://open/' + paper + '?page=1'
      const tag = 'PaperViz-' + paper
      const same =
        '已有相关条目，请在 Zotero 核对，未改写 · Possible duplicate. Check the existing item in Zotero.'
      const found = await api(items + '/top?tag=' + tag + '&limit=2', signal, auth)
      if (!Array.isArray(found.result) || found.total !== found.result.length || found.total > 1)
        throw Error(same)
      let id
      if (found.total) id = keyOf(found.result[0].key)
      else {
        const query = new URLSearchParams({ q: title.slice(0, 150), limit: '100' })
        const hits = await api(items + '/top?' + query, signal, auth)
        if (
          !Array.isArray(hits.result) ||
          hits.total !== hits.result.length ||
          hits.result.some((r) => r.data?.title?.trim().toLowerCase() === title.trim().toLowerCase())
        )
          throw Error(same)
        check()
        const key = web ? webKey : await authorize(target, signal)
        check()
        const { result } = await api(items, signal, {
          key,
          server: target.server,
          version: target.version,
          data: [
            {
              itemType: 'document',
              title,
              url: link,
              creators: author ? [{ creatorType: 'author', name: author }] : [],
              tags: [{ tag }],
              collections: [collection],
              relations: {},
            },
          ],
        })
        if (!result || Object.keys(result.failed || {}).length) throw Error(uncertain)
        id = keyOf(result.successful?.[0]?.key || result.success?.[0])
      }
      const { result: item } = await api(items + '/' + id, signal, auth)
      if (
        item?.library?.type !== 'user' ||
        (target.user && item.library.id !== target.user) ||
        item.key !== id ||
        item.data?.itemType !== 'document' ||
        item.data.url !== link ||
        !Array.isArray(item.data.collections) ||
        !item.data.collections.includes(collection) ||
        !item.data.tags?.some((entry) => entry.tag === tag)
      )
        throw Error(same)
      check()
      const zoteroCitation = { key: id, server: saved.server, user: target.user, collection, sha256: paper }
      store.patch(paper, { metadata: { zoteroCitation } })
      notify(paper)
      return { created: !found.total, web }
    } finally {
      if (operation?.controller === controller) operation = null
    }
  }
  async function open() {
    const { key } = await verify()
    await electron.shell.openExternal('zotero://select/library/collections/' + key)
  }
  function disconnect() {
    reset()
    if (config().collection) set({ collection: null })
  }
  return {
    plan,
    add,
    connect,
    verify,
    open,
    disconnect,
    reset,
    cancel: ({ ticket }) => {
      if (operation && operation.ticket === ticket) operation.controller.abort()
    },
  }
}
module.exports = { createCollections, restoreCollection }
