'use strict'
// The PDF owns local work. Zotero provides a second, independently reviewed
// reference. A title, item version or DOI is never a local paper identifier.
const { keyOf, serverId } = require('./zotero.cjs')
const { createHash } = require('node:crypto')
const { identifier } = require('./zotero-doi.cjs')

const fields = [
  'title',
  'author',
  'date',
  'publicationTitle',
  'volume',
  'issue',
  'pages',
  'doi',
  'citationKey',
  'filename',
]
const missing = '未找到有效关联，书库内容已保留。 · No valid link. The library was left intact.'
const stale = '题录或书库已变动，请重新核对。 · Reference or library changed. Check again.'
const validID = (id) => typeof id === 'string' && /^[0-9a-f]{64}$/.test(id)
function text(value) {
  if (value == null) return ''
  if (typeof value !== 'string' || value.includes('\0')) throw Error(missing)
  return value
}
const doi = (value) => identifier(value).toLowerCase()
function checked(id, link) {
  if (!validID(id) || !link || link.sha256 !== id) throw Error(missing)
  keyOf(link.key)
  if (link.parent != null) keyOf(link.parent)
  serverId(link.server)
  for (const key of [...fields, 'added', 'parentAdded', 'fileModified', 'fileTag']) text(link[key])
  for (const key of ['version', 'parentVersion', 'fileSize']) {
    if (link[key] != null && (!Number.isSafeInteger(link[key]) || link[key] < 0)) throw Error(missing)
  }
  return link
}
// A proven mismatch can outlive both the preview and its device. Preserve
// just the warning, never another PDF, credentials or unconfirmed paths.
const mismatch = (id) =>
  'zotero-recheck-' +
  createHash('sha256')
    .update('pv-ref/' + id)
    .digest('hex')
function restorable(papers, existing) {
  const keys = new Set()
  for (const { id, metadata } of papers) {
    if (existing.has(id)) continue
    const source = JSON.parse(metadata)?.zotero
    if (!source) continue
    try {
      checked(id, source)
      keys.add(mismatch(id))
    } catch {} // An invalid link cannot carry a warning onto another device.
  }
  return keys
}
function read(store, id) {
  if (!store || !validID(id)) throw Error(missing)
  const item = store.item(id)
  if (!item || item.deleted) throw Error(missing)
  return {
    id,
    title: text(item.title),
    author: text(item.author),
    link: checked(id, item.metadata?.zotero),
  }
}
// Pre-1.2 attachments sometimes used their own key as the parent.
const parent = (link) => link.parent || link.key
const conflict =
  '此 PDF 已有不同的关联。请在「已关联论文」核对。 · PDF already linked. Review it in Linked papers.'
function compare(saved, next) {
  if (
    saved.key !== next.key ||
    parent(saved) !== parent(next) ||
    (saved.server && saved.server !== next.server) ||
    (saved.added && saved.added !== next.added) ||
    (saved.parentAdded && saved.parentAdded !== next.parentAdded)
  )
    throw Error(conflict)
  const previous = doi(saved.doi),
    incoming = doi(next.doi)
  const sameDOI = previous && previous === incoming
  const changedDOI = !!(saved.doi && !sameDOI && saved.doi !== next.doi)
  const knownDates = !!(saved.added && saved.parentAdded)
  const fileChanged =
    // On a known instance the attachment version can be the only signal.
    // A parent-only bump or an older client's sync counter is insufficient.
    (!!saved.server && Number.isSafeInteger(saved.version) && next.version > saved.version) ||
    ['fileSize', 'fileTag', 'fileModified'].some(
      (k) => saved[k] != null && saved[k] !== '' && saved[k] !== next[k],
    ) ||
    text(saved.filename) !== text(next.filename)
  // A missing server id is normal on older clients. Matching dates or a DOI
  // corroborate the selected parent and attachment. No silent upgrades.
  const uncertain = !saved.server && ((!sameDOI && !knownDates) || !!next.server)
  const changes = fields.filter((k) => text(saved[k]) !== text(next[k]))
  const older = !!(
    saved.server &&
    (saved.version > next.version || saved.parentVersion > next.parentVersion)
  )
  const block = older ? 'older' : changedDOI ? 'doi' : null
  const requiresFile = fileChanged || uncertain || saved.relinked === true
  return { changes, block, requiresFile, fileChanged, uncertain }
}
function review(before, next, proof) {
  const saved = before.link
  const change = compare(saved, next)
  // Keep the last capture's unrecognized metadata. Only reviewed Zotero
  // fields advance. The stored PDF id always remains the original digest.
  const link = { ...saved, ...next, sha256: before.id, relinked: proof ? false : !!saved.relinked }
  if (proof) for (const key of ['fileSize', 'fileTag']) if (next[key] == null) delete link[key]
  const eligible = ['title', 'author'].filter(
    (k) =>
      change.changes.includes(k) &&
      before[k] &&
      before[k] === saved[k] &&
      next[k]?.trim() &&
      next[k] !== next.key &&
      next[k] !== next.parent,
  )
  const changed =
    change.changes.length ||
    change.fileChanged ||
    (!!next.server && !saved.server) ||
    // If an old, otherwise identical reference used to need a manual proof,
    // let the user retain the now corroborated identity for next time.
    (proof && change.uncertain && next.added && next.parentAdded) ||
    (proof && saved.relinked === true)
  const state = change.block
    ? 'conflict'
    : change.requiresFile && !proof
      ? 'verify'
      : changed
        ? 'ready'
        : 'same'
  return { ...change, eligible, state, proof, link }
}
// Show distinct copies side by side. A shared DOI does not imply matching
// pagination, and two PDFs on one item may include a separate supplement.
const normalized = new WeakMap()
function sourceDOI(link) {
  const entry = normalized.get(link)
  if (entry && entry.raw === link.doi) return entry.value
  const value = doi(link.doi)
  normalized.set(link, { raw: link.doi, value })
  return value
}

function relation(a, b, selectedDOI) {
  const sameParent =
    parent(a) === parent(b) && (!a.parentAdded || !b.parentAdded || a.parentAdded === b.parentAdded)
  if (sameParent && (!a.server || !b.server || a.server === b.server)) {
    const sameFile = a.key === b.key && (!a.added || !b.added || a.added === b.added)
    if ((sameFile || a.key !== b.key) && (a.comparedWith === b.sha256 || b.comparedWith === a.sha256))
      return 'comparison'
    if (a.server && b.server) return sameFile ? 'attachment' : 'parent'
  }
  if (selectedDOI && selectedDOI === sourceDOI(b)) return 'doi'
  return null
}
function localRow(row) {
  const link = checked(row.id, JSON.parse(row.source))
  return { id: row.id, title: text(row.title), author: text(row.author), link }
}
// Reuse only the local listing while the settings pane is in use. The
// in-process write count and SQLite's other-connection change indicator
// invalidate it independently. Never consult this list for a write or GET.
const folded = new WeakMap()
function catalog(store) {
  let rows, stamp, expiry, indexed
  function clear() {
    clearTimeout(expiry)
    rows = stamp = expiry = null
    indexed = false
  }
  function* entries() {
    if (!store) return
    const current = store.db
      .prepare('SELECT total_changes() AS writes, data_version FROM pragma_data_version')
      .get()
    if (rows && stamp.writes === current.writes && stamp.data_version === current.data_version) {
      expiry.refresh()
      // A one-off search should not build a second copy of the catalog.
      // Promote only a reused, current listing. Both expire together.
      if (!indexed) {
        for (const row of rows) {
          if (row.invalid) continue
          Object.freeze(row.link)
          folded.set(Object.freeze(row), null)
        }
        indexed = true
      }
      yield* rows
      return
    }
    clear()
    const select = store.db.prepare(
      `SELECT id,title,author,json_extract(metadata,'$.zotero') AS source
        FROM papers WHERE deleted=0 AND json_type(metadata,'$.zotero')='object'
        ORDER BY updated DESC,id`,
    )
    let next = [],
      units = 0
    for (const raw of select.iterate()) {
      let row
      try {
        row = localRow(raw)
      } catch {
        // Do not let a malformed backup link invalidate all other references.
        row = { id: raw.id, title: raw.title || raw.id, invalid: true }
      }
      if (next) {
        units += raw.source.length + (raw.title?.length || 0) + (raw.author?.length || 0) + raw.id.length
        if (units > 4 * 1024 * 1024 || next.length >= 12000) next = null
        else next.push(row)
      }
      yield row
    }
    // Oversized collections still stream normally. Idle expiry does no I/O.
    if (next) {
      rows = next
      stamp = current
      expiry = setTimeout(clear, 30000)
      expiry.unref()
    }
  }
  return { entries, clear }
}
function related(rows, selected) {
  const selectedDOI = doi(selected.link.doi)
  let count = 0
  // Recency breaks ties only. Keep the comparison that motivated this
  // screen above unrelated supplements and same-DOI reading copies.
  const groups = { comparison: [], attachment: [], parent: [], doi: [] }
  for (const row of rows) {
    if (row.invalid || row.id === selected.id) continue
    const reason = relation(selected.link, row.link, selectedDOI)
    if (!reason) continue
    count++
    const group = groups[reason]
    if (group.length < 12) group.push({ id: row.id, title: row.title, filename: row.link.filename, reason })
  }
  const { comparison, attachment, parent, doi: matches } = groups
  return { count, items: comparison.concat(attachment, parent, matches).slice(0, 12) }
}
function lookup(q) {
  const term = String(q).trim().slice(0, 300).toLocaleLowerCase()
  // Accept a pasted citation or a note's back-link as local search text.
  // Do not resolve the URL or contact a provider.
  const key = /^(?:@([^\s]+)|\[@\{([^{}\s]+)\}\]|\[@([^\s\]]+)\])$/u.exec(term)
  if (key) return key[1] || key[2] || key[3]
  const source =
    /^(?:zotero:\/\/select\/library\/items\/([a-z0-9]{8})|paperviz:\/\/open\/([0-9a-f]{64})(?:\?.*)?)$/.exec(
      term,
    )
  if (source) return source[1] || source[2]
  return doi(term) || term
}
function matchesTerm(row, term) {
  const { id, title, author, link } = row
  if (term.startsWith('10.') && link && sourceDOI(link).toLocaleLowerCase().includes(term)) return true
  const cached = !term.includes('\0') && folded.has(row)
  const current = cached && folded.get(row)
  if (current) return current.includes(term)
  const values = [
    title,
    author,
    link?.key,
    link?.parent,
    link?.title,
    link?.author,
    link?.date,
    link?.publicationTitle,
    link?.volume,
    link?.issue,
    link?.pages,
    link?.filename,
    link?.citationKey,
    link?.doi,
    id,
  ]
  if (!cached) return values.some((v) => v?.toLocaleLowerCase().includes(term))
  // A separator prevents matches across two distinct bibliographic fields.
  const text = values.map((v) => v?.toLocaleLowerCase()).join('\0')
  folded.set(row, text)
  return text.includes(term)
}

function list(rows, { q = '', start = 0, attention = false }, state) {
  const term = lookup(q)
  const index = Number.isSafeInteger(start) && start > 0 ? start : 0
  const items = []
  let total = 0,
    count = 0,
    reviewCount = 0
  for (const row of rows) {
    total++
    const status = row.invalid ? 'invalid' : state(row)
    const pending = ['ready', 'verify', 'conflict', 'error', 'invalid'].includes(status)
    if (pending) reviewCount++
    if (attention && !pending) continue
    const { id, title, author, link } = row
    if (term && !matchesTerm(row, term)) continue
    if (count++ >= index && items.length < 20)
      items.push({
        id,
        title,
        author,
        date: link?.date,
        publicationTitle: link?.publicationTitle,
        filename: link?.filename,
        doi: link?.doi,
        citationKey: link?.citationKey,
        status,
      })
  }
  return { total, count, items, reviewCount, start: index }
}

module.exports = {
  catalog,
  read,
  list,
  related,
  review,
  compare,
  checked,
  conflict,
  stale,
  fields,
  parent,
  mismatch,
  restorable,
}
