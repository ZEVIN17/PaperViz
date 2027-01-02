'use strict'
const { check } = require('./zotero-transfer.cjs')
const { entry, keyOf, publicationField } = require('./zotero.cjs')
const { identifier } = require('./zotero-doi.cjs')
const fold = (s) =>
  String(s || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{Z}\p{P}\s]+/gu, '')
const doi = (s) => identifier(s).toLowerCase()
const isPDF = (r) => r?.data.itemType === 'attachment' && r.data.contentType === 'application/pdf'
const tag = (id) => 'PaperViz-' + id
const marked = (r, id) => r?.data.tags?.some((t) => t.tag === tag(id))
const pdfFields = ['date', 'publicationTitle', 'volume', 'issue', 'pages']
function reference(parent, attachment, id, server) {
  const record = entry(parent),
    file = entry(attachment)
  const { title, author, doi, citationKey } = record
  return {
    sha256: id,
    server,
    title,
    author,
    doi,
    citationKey,
    key: file.key,
    parent: file.parent,
    filename: file.filename,
    version: file.version,
    parentVersion: record.version,
    fileTag: attachment.data.md5 || '',
    added: attachment.data.dateAdded || '',
    fileModified: attachment.data.dateModified || '',
    parentAdded: parent.data.dateAdded || '',
    link: file.link,
    ...Object.fromEntries(pdfFields.map((k) => [k, publicationField(parent.data, k)])),
  }
}
function citation(row) {
  const m = row.metadata
  const info = m.bibliography || m
  const fields = {}
  for (const k of pdfFields) if (typeof info[k] === 'string' && info[k].trim()) fields[k] = info[k].trim()
  const DOI = identifier(info.doi || info.DOI || row.detectedDOI)
  if (DOI) fields.DOI = DOI
  if (!fields.date && /^\d{4}$/.test(info.year)) fields.date = String(info.year)
  if (info.itemType === 'conferencePaper') {
    if (fields.publicationTitle) fields.proceedingsTitle = fields.publicationTitle
    delete fields.publicationTitle
    delete fields.issue
  }
  const itemType =
    info.itemType === 'conferencePaper'
      ? 'conferencePaper'
      : fields.DOI || fields.publicationTitle || info.itemType === 'journalArticle'
        ? 'journalArticle'
        : 'document'
  return {
    itemType,
    title: row.title,
    creators: creators(row.author),
    ...fields,
    tags: [{ tag: tag(row.id) }],
    url: 'paperviz://open/' + row.id + '?page=1',
  }
}
function creators(author) {
  return (author || '')
    .split(/\s*;\s*/)
    .filter(Boolean)
    .map((name) => ({ creatorType: 'author', name }))
}

function group(rows, keys) {
  const out = new Map()
  for (const r of rows)
    for (const k of new Set(keys(r)))
      if (k) {
        if (!out.has(k)) out.set(k, [])
        out.get(k).push(r)
      }
  return out
}
function index(items) {
  const parents = [],
    files = []
  for (const r of items.values()) {
    if (isPDF(r)) files.push(r)
    if (!['attachment', 'note', 'annotation'].includes(r.data.itemType) || (isPDF(r) && !r.data.parentItem))
      parents.push(r)
  }
  return {
    parents,
    files,
    byTitle: group(parents, (r) => [fold(entry(r).title)]),
    byDOI: group(parents, (r) => [doi(r.data.DOI)]),
    byTag: group(parents, (r) =>
      (r.data.tags || []).map((t) => t.tag).filter((t) => t.startsWith('PaperViz-')),
    ),
    byMD5: group(files, (r) => [r.data.md5?.toLowerCase()]),
    children: group(files, (r) => [r.data.parentItem || r.key]),
  }
}

// A library version is local to a single server. Reconcile membership from the
// key set as well as fetching changed rows (a removed item won't appear in since).
async function catalog(client, collection, cache, sharing) {
  const includeChildren = sharing ? (sharing.folders ? 'topics' : 'root') : false
  const { version } = await client.api('collections?limit=1')
  check(Number.isSafeInteger(version) && version >= 0)
  if (cache.version === version && !!cache.includeChildren === includeChildren) return cache
  const valid = (row) =>
    row.library?.type === 'user' &&
    (!collection.user || row.library.id === collection.user) &&
    !row.data.deleted
  const collections = new Map(),
    items = new Map()
  let start = 0
  for (;;) {
    const page = await client.api('collections?limit=100&start=' + start)
    check(page.version === version && Array.isArray(page.value) && Number.isSafeInteger(page.total))
    for (const r of page.value) {
      check(valid(r) && !collections.has(keyOf(r.key)))
      collections.set(r.key, r)
    }
    start += page.value.length
    if (start === page.total) break
    check(page.value.length && start < page.total)
  }
  const filter = 'itemType=-annotation&itemType=-note'
  const all = await client.api('items?format=versions&' + filter)
  check(all.version === version && all.value && !Array.isArray(all.value) && typeof all.value === 'object')
  const keys = Object.keys(all.value)
  check(!all.total || keys.length === all.total)
  const changed = []
  for (const key of keys) {
    const old = cache.items?.get(keyOf(key))
    if (old && old.version === all.value[key]) items.set(key, old)
    else changed.push(key)
  }
  for (let i = 0; i < changed.length; i += 50) {
    const batch = changed.slice(i, i + 50)
    // Local Zotero 11 can include a parent's children even for a single
    // requested key. Filter those out and continue past full pages.
    const missing = new Set(batch)
    let offset = 0
    while (missing.size) {
      const page = await client.api(
        'items?limit=100&start=' + offset + '&' + filter + '&itemKey=' + batch.join(','),
      )
      check(page.version === version && Array.isArray(page.value) && page.value.length)
      for (const r of page.value) {
        if (!missing.delete(r.key) || ['note', 'annotation'].includes(r.data.itemType)) continue
        check(valid(r) && r.version === all.value[r.key])
        items.set(r.key, r)
      }
      offset += page.value.length
      check(!missing.size || offset < page.total)
    }
  }
  check(collections.has(collection.key), 'scope')
  if (includeChildren) {
    // Fetch private writing only after approval. A child may belong to a PDF
    // instead of its citation. Do not query unrelated library notes.
    const allowed = new Set([collection.key])
    if (sharing.folders)
      for (const r of collections.values())
        if (r.data.parentCollection === collection.key) allowed.add(r.key)
    const parents = new Set(
      [...items.values()].filter((r) => r.data.collections?.some((k) => allowed.has(k))).map((r) => r.key),
    )
    const targets = new Set(parents)
    for (const row of items.values())
      if (isPDF(row) && parents.has(row.data.parentItem)) targets.add(row.key)
    const writes = new Map()
    const selected = [...targets]
    const size = client.web ? 1 : 50
    for (let i = 0; i < selected.length; i += size) {
      const versions = await childrenOf(client, selected.slice(i, i + size), version)
      for (const [child, v] of Object.entries(versions)) {
        if (items.has(child)) continue
        const prev = cache.items?.get(child)
        if (prev?.version === v && targets.has(prev.data.parentItem)) items.set(child, prev)
        else writes.set(child, v)
      }
    }
    const keys = [...writes.keys()]
    for (let i = 0; i < keys.length; i += 50) {
      const batch = keys.slice(i, i + 50)
      const page = await client.api('items?limit=100&itemKey=' + batch.join(','))
      check(page.version === version && Array.isArray(page.value))
      for (const r of page.value) {
        if (!batch.includes(r.key)) continue
        check(valid(r) && r.version === writes.get(r.key) && targets.has(r.data.parentItem))
        items.set(r.key, r)
      }
      check(batch.every((key) => items.has(key)))
    }
  }
  Object.assign(cache, { version, items, collections, includeChildren })
  return cache
}
async function childrenOf(client, key, expected) {
  // Zotero 11 local /children omits PDF annotations. Its itemKey search
  // includes children, so filter that scoped set by the two writing types.
  const batch = (Array.isArray(key) ? key : [key]).map((k) => keyOf(k))
  check(batch.length && batch.length <= 50)
  const result = await client.api(
    client.web
      ? 'items/' + batch[0] + '/children?format=versions'
      : 'items?format=versions&itemType=note%20%7C%7C%20annotation&itemKey=' + batch.join(','),
  )
  const { value } = result
  check(
    value && typeof value === 'object' && !Array.isArray(value) && result.version === expected,
    'changed',
  )
  const rows = Object.entries(value)
  check(!result.total || result.total === rows.length)
  for (const [child, v] of rows) check(keyOf(child) && Number.isSafeInteger(v))
  return value
}
module.exports = {
  childrenOf,
  fold,
  doi,
  isPDF,
  tag,
  marked,
  reference,
  citation,
  creators,
  group,
  index,
  catalog,
}
