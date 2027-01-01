'use strict'
const { candidate, inspect } = require('./zotero-file.cjs')
const { isDeepStrictEqual } = require('node:util')

const base = 'http://127.0.0.1:23119/api/'
function keyOf(value) {
  if (typeof value !== 'string' || !/^[A-Z0-9]{8}$/.test(value))
    throw new Error('条目标识无效 · Invalid Zotero key.')
  return value
}
const link = (key) => 'zotero://select/library/items/' + keyOf(key)
const changed = 'Zotero 资料库或条目已变化，请重新检索 · Zotero library or item changed. Search again.'
function serverId(value) {
  if (value == null || value === '') return ''
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(value)) throw Error(changed)
  return value
}
function field(value) {
  if (value == null) return ''
  if (typeof value !== 'string' || value.includes('\0')) throw Error(changed)
  return value
}
// Zotero item schema 48. Only the primary creator feeds the desk author
// field. An editor, translator or reviewed author is not a coauthor.
const principal = new Map([
  ['artwork', 'artist'],
  ['audioRecording', 'performer'],
  ['bill', 'sponsor'],
  ['computerProgram', 'programmer'],
  ['film', 'director'],
  ['hearing', 'contributor'],
  ['interview', 'interviewee'],
  ['map', 'cartographer'],
  ['patent', 'inventor'],
  ['podcast', 'podcaster'],
  ['presentation', 'presenter'],
  ['radioBroadcast', 'creator'],
  ['tvBroadcast', 'director'],
  ['videoRecording', 'creator'],
])
const aliases = new Map([
  ['bill', { volume: 'codeVolume', pages: 'codePages' }],
  ['blogPost', { publicationTitle: 'blogTitle' }],
  ['bookSection', { publicationTitle: 'bookTitle' }],
  ['case', { title: 'caseName', date: 'dateDecided', volume: 'reporterVolume', pages: 'firstPage' }],
  ['conferencePaper', { publicationTitle: 'proceedingsTitle' }],
  ['dictionaryEntry', { publicationTitle: 'dictionaryTitle' }],
  ['email', { title: 'subject' }],
  ['encyclopediaArticle', { publicationTitle: 'encyclopediaTitle' }],
  ['forumPost', { publicationTitle: 'forumTitle' }],
  ['patent', { date: 'issueDate' }],
  ['presentation', { publicationTitle: 'sessionTitle' }],
  ['radioBroadcast', { publicationTitle: 'programTitle' }],
  ['statute', { title: 'nameOfAct', date: 'dateEnacted' }],
  ['tvBroadcast', { publicationTitle: 'programTitle' }],
  ['webpage', { publicationTitle: 'websiteTitle' }],
])
function publicationField(data, name) {
  const alias = aliases.get(data.itemType)?.[name]
  return field(data[name]) || (alias ? field(data[alias]) : '')
}
function entry(item) {
  const { key, version, data } = item
  if (
    !data ||
    data.deleted ||
    (data.key && data.key !== key) ||
    item.library?.type === 'group' ||
    !Number.isSafeInteger(version) ||
    version < 0 ||
    (data.creators != null && !Array.isArray(data.creators))
  )
    throw Error(changed)
  const role = principal.get(data.itemType) || 'author'
  const author = (data.creators || [])
    .filter((c) => !c?.creatorType || c.creatorType === role)
    .map((c) => field(c?.name) || [field(c?.firstName), field(c?.lastName)].filter(Boolean).join(' '))
    .filter(Boolean)
    .join(', ')
  return {
    key: keyOf(key),
    version,
    server: serverId(item.server),
    citationKey:
      field(data.citationKey).trim() ||
      /^Citation Key:[ \t]*(\S+)[ \t]*$/im.exec(field(data.extra))?.[1] ||
      '',
    title: publicationField(data, 'title') || field(data.filename) || key,
    author,
    link: link(key),
    doi: field(data.DOI),
    parent: data.parentItem ? keyOf(data.parentItem) : null,
    filename: field(data.filename),
  }
}
function createZotero({ electron, request = fetch }) {
  let session = new AbortController()
  function disconnect() {
    session.abort()
    session = new AbortController()
  }
  async function get(resource = '', output = 'json', expected = '', signal) {
    const server = serverId(expected)
    const timeout = AbortSignal.timeout(10000)
    signal = signal ? AbortSignal.any([signal, session.signal]) : session.signal
    signal.throwIfAborted()
    let response
    try {
      response = await request(base + resource, {
        method: 'GET',
        headers: { 'Zotero-API-Version': '3', ...(server ? { 'Zotero-Server-ID': server } : {}) },
        signal: AbortSignal.any([signal, timeout]),
        redirect: 'error',
      })
    } catch {
      signal?.throwIfAborted()
      throw new Error('打开 Zotero 并启用本机 API · Open Zotero and enable the local API.')
    }
    signal?.throwIfAborted()
    const current = serverId(response.headers.get('Zotero-Server-ID'))
    if (response.status === 412 || (server && current !== server)) throw Error(changed)
    if (response.status === 403)
      throw new Error(
        '请在 Zotero 设置 → 高级中允许本机应用通信 · Enable local communication in Zotero Settings → Advanced.',
      )
    if (!response.ok)
      throw new Error(
        `Zotero HTTP ${response.status} · 请检查本地附件和权限 · Check local files and permissions.`,
      )
    if (response.headers.get('Zotero-API-Version') !== '3')
      throw new Error('需要 Zotero API v3 · Zotero API v3 required.')
    if (output === 'test') {
      await response.body?.cancel()
      return 'Zotero · API v3'
    }
    if (output !== 'json') return response.text()
    const data = await response.json()
    signal.throwIfAborted()
    for (const item of Array.isArray(data) ? data : [data]) item.server = current
    return data
  }
  async function search({ q = '', start = 0 }, collection) {
    const params = new URLSearchParams({
      q: String(q),
      limit: '40',
      start: String(Math.max(0, Math.floor(start) || 0)),
      sort: 'dateModified',
      direction: 'desc',
    })
    const prefix = collection ? 'users/0/collections/' + keyOf(collection.key) + '/' : 'users/0/'
    return (await get(prefix + 'items/top?' + params, 'json', collection?.server)).map(entry)
  }
  const isPdf = (item) =>
    item.data?.itemType === 'attachment' && item.data.contentType === 'application/pdf'
  async function children(key, server, signal) {
    const resource = 'users/0/items/' + keyOf(key)
    return get(resource + '/children?itemType=attachment', 'json', server, signal)
  }
  async function attachments({ key, server }) {
    const rows = await children(key, server)
    if (!rows.length) {
      const item = await get('users/0/items/' + keyOf(key), 'json', server)
      if (item.key !== key) throw Error(changed)
      if (isPdf(item)) rows.push(item)
    }
    return rows
      .filter(isPdf)
      .map(entry)
      .filter((file) => (file.parent || file.key) === key)
  }
  function fileFields(item, file) {
    const size = item.links?.enclosure?.length
    // Optional hints can indicate a change. None proves that the stored PDF
    // still has the same bytes as the unexamined source.
    return {
      key: file.key,
      parent: file.parent,
      server: file.server,
      version: file.version,
      link: file.link,
      filename: file.filename,
      added: field(item.data.dateAdded),
      fileModified: field(item.data.dateModified),
      ...(Number.isSafeInteger(size) && size >= 0 ? { fileSize: size } : {}),
      ...(typeof item.data.md5 === 'string' && /^[0-9a-f]{32}$/i.test(item.data.md5)
        ? { fileTag: item.data.md5.toLowerCase() }
        : {}),
    }
  }
  // Build the comparison target entirely from the checked parent and its
  // returned children. The renderer can choose a key, never supply a path.
  async function alternatives(reference, signal) {
    const rows = await children(reference.parent, reference.server, signal)
    const { fileSize, fileTag, ...source } = reference
    const selected = new Map()
    for (const item of rows) {
      if (!isPdf(item) || item.data.deleted || item.key === reference.key) continue
      const file = entry(item)
      if (file.parent !== reference.parent) continue
      if (file.server !== reference.server || selected.has(file.key)) throw Error(changed)
      selected.set(file.key, { ...source, ...fileFields(item, file) })
    }
    return [...selected.values()]
  }
  // Only read the selected PDF item's metadata and its authoritative parent.
  // Zotero before v10 can return version 0 for every local modification.
  async function reference(data, signal) {
    const { key, parent, server } = data
    signal = signal ? AbortSignal.any([signal, session.signal]) : session.signal
    const resource = 'users/0/items/' + keyOf(key)
    const item = await get(resource, 'json', server, signal)
    if (item.key !== key || !isPdf(item)) throw new Error('请选择 PDF 附件 · Select a PDF attachment.')
    const file = entry(item)
    // Standalone files have an explicit null parent or, in older saved
    // links, none at all. Reject a move before contacting a new parent.
    if (
      (Object.hasOwn(data, 'parent') || Object.hasOwn(data, 'sha256')) &&
      (file.parent || key) !== keyOf(parent ?? key)
    )
      throw Error(changed)
    const source = file.parent
      ? await get('users/0/items/' + file.parent, 'json', file.server, signal)
      : item
    if (
      source.key !== (file.parent || key) ||
      source.server !== file.server ||
      (file.parent && ['attachment', 'note', 'annotation'].includes(source.data?.itemType))
    )
      throw Error(changed)
    signal.throwIfAborted()
    const record = entry(source)
    return {
      ...fileFields(item, file),
      title: record.title,
      author: record.author,
      date: publicationField(source.data, 'date'),
      publicationTitle: publicationField(source.data, 'publicationTitle'),
      volume: publicationField(source.data, 'volume'),
      issue: publicationField(source.data, 'issue'),
      pages: publicationField(source.data, 'pages'),
      doi: record.doi,
      citationKey: record.citationKey,
      parentVersion: record.version,
      parentAdded: field(source.data.dateAdded),
    }
  }
  async function attachment(data, signal, expected, keep = true) {
    signal = signal ? AbortSignal.any([signal, session.signal]) : session.signal
    const fileInfo = await reference(data, signal)
    if (expected && !isDeepStrictEqual(expected, fileInfo)) throw Error(changed)
    const resource = 'users/0/items/' + fileInfo.key
    let defaultPath
    try {
      defaultPath = candidate(await get(resource + '/file/view/url', 'text', fileInfo.server, signal))
    } catch (e) {
      if (e.message === changed) throw e
    }
    signal.throwIfAborted()
    // Never trust a file path from another local process. Require the native picker.
    const { canceled, filePaths } = await electron.dialog.showOpenDialog({
      title: '确认 Zotero 附件 · Confirm Zotero PDF',
      defaultPath,
      properties: ['openFile'],
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    })
    signal.throwIfAborted()
    if (canceled) throw Object.assign(new Error('已取消 · Cancelled.'), { code: 'PICKER_CANCELLED' })
    const file = filePaths[0]
    if (expected && file !== defaultPath)
      throw Error('请选择 Zotero 提示的原附件。 · Choose the file identified by Zotero.')
    const { bytes, sha256, confirm } = await inspect(file, signal, keep)
    // The picker may have remained open while a citation or parent changed.
    if (!isDeepStrictEqual(await reference(fileInfo, signal), fileInfo)) throw Error(changed)
    await confirm()
    return {
      ...fileInfo,
      bytes,
      sha256,
      relinked: file !== defaultPath,
    }
  }
  async function backlink({ key, server }) {
    if (server) await get('', 'test', server)
    await electron.shell.openExternal(link(key))
    return { ok: true }
  }
  return {
    search,
    attachments,
    reference,
    alternatives,
    attachment,
    backlink,
    disconnect,
    test: () => get('', 'test'),
  }
}
module.exports = { createZotero, keyOf, serverId, entry, publicationField }
