'use strict'
// A durable, reversible transition for an already bound pair. Absence, a
// detached item, a different database and a new grant never imply deletion.
const { hash } = require('node:crypto')
const { check } = require('./zotero-transfer.cjs')
function signature(...values) {
  return hash('sha256', JSON.stringify(values))
}
function remoteSig(row) {
  const { key, version, dateModified, deleted, collections, ...body } = row.data
  return signature(row.key, body)
}
const memberships = (r) => [...(r.data.collections || [])].sort()
const localSig = (p) =>
  signature(
    p.title,
    p.author,
    p.metadata.folder,
    p.metadata.bibliography,
    p.metadata.zotero?.key,
    p.metadata.zotero?.parent,
  )
function recordStamp(store, id) {
  return signature(
    store.db
      .prepare(
        "SELECT kind,id,updated FROM records WHERE paper=? AND kind IN ('marks','note') ORDER BY kind,id",
      )
      .all(id),
  )
}
function binding(store, scope, p, parent, file, insideKey, descendants, collections) {
  const members = memberships(parent)
  const external = members.filter((k) => !insideKey(k))
  const children = [...(descendants.get(parent.key) || []), ...(descendants.get(file.key) || [])].filter(
    (x) => x.key !== file.key,
  )
  return {
    grant: scope.grant,
    members,
    external,
    names: external.map((k) => collections.get(k)?.data.name || k),
    companion: children.some(
      (x) => !x.data.tags?.some((t) => t.tag?.startsWith('PV:' + p.id.slice(0, 16) + ':')),
    ),
    childStamp: signature(children.map((x) => [x.key, x.version]).sort()),
    local: localSig(p),
    records: recordStamp(store, p.id),
    remote: remoteSig(parent),
    pdf: remoteSig(file),
  }
}
async function transition({
  p,
  store,
  scope,
  version,
  items,
  collections,
  insideKey,
  client,
  get,
  save,
  guard,
  write,
  issue,
  changed,
  children,
}) {
  const id = p.id,
    prior = get('p:' + id),
    b = prior?.bound
  if (!scope.grant || b?.grant !== scope.grant || !scope.deletions) return false
  const fenceKey = 'trash:' + id
  let fence = get(fenceKey)
  if (fence?.grant !== scope.grant) fence = null
  const parent = items.get(prior.parent)
  if (!p.deleted && parent && !fence) return false
  const conflict = () => {
    issue(id, 'deletion', p.title)
    return true
  }
  if (
    p.metadata.zotero?.key !== prior.file ||
    p.metadata.zotero?.sha256 !== id ||
    prior.parent !== (p.metadata.zotero?.parent || prior.file)
  )
    return conflict()
  const sameLocal = () => {
    const now = store.item(id)
    return (
      now && now.deleted === p.deleted && localSig(now) === b.local && recordStamp(store, id) === b.records
    )
  }
  const checked = () => {
    guard()
    check(sameLocal())
  }
  if (!sameLocal()) return conflict()
  const inspect = async (key) => {
    try {
      return await client.item('items', key, true)
    } catch (e) {
      if (e.code === 'missing') return null
      throw e
    }
  }
  const current = parent || (await inspect(prior.parent))
  if (!current || remoteSig(current) !== b.remote) return conflict()
  const file = prior.file === prior.parent ? current : items.get(prior.file) || (await inspect(prior.file))
  if (!file || remoteSig(file) !== b.pdf || (file.data.parentItem || file.key) !== current.key)
    return conflict()
  const trash = !!current.data.deleted,
    membership = memberships(current)
  const original = signature(membership) === signature(b.members)
  const detached = signature(membership) === signature(b.external)
  // Verify before reattaching anything. Reused collection names or moved
  // subcollections cannot gain new members from an old tombstone.
  if (
    !b.members.some(insideKey) ||
    b.members.some((k) => !collections.has(k) || (!b.external.includes(k) && !insideKey(k)))
  )
    return conflict()
  if (!fence) {
    if (!original || !b.members.some(insideKey)) return conflict()
    if (trash) {
      if (!p.deleted) {
        checked()
        save(fenceKey, { grant: scope.grant, mode: 'trash', origin: 'zotero', version: current.version })
        store.patch(id, { deleted: Date.now() })
        changed(id)
      }
      return true
    }
    if (!p.deleted) return false
    const now = binding(store, scope, p, current, file, insideKey, children, collections)
    if (
      b.childStamp !== now.childStamp ||
      file.version !== prior.version ||
      current.version !== prior.parentVersion
    )
      return conflict()
    const explicit = get('all:' + id)
    const all =
      explicit &&
      explicit.grant === scope.grant &&
      explicit.snapshot === signature(b) &&
      explicit.when === p.deleted
    // Shared records or parents with unrelated children keep their other memberships.
    let extra = false
    if (!scope.shareNotes) {
      // Only keys and versions. No private note bodies without a sharing grant.
      const { childrenOf } = require('./zotero-catalog.cjs')
      for (const parentKey of new Set([current.key, file.key])) {
        const ids = Object.keys(await childrenOf(client, parentKey, version))
        if (ids.some((key) => key !== file.key && !items.has(key))) extra = true
      }
    }
    const mode = extra || ((b.external.length || b.companion) && !all) ? 'detach' : 'trash'
    fence = { grant: scope.grant, mode, origin: 'desk', pending: true }
    checked()
    save(fenceKey, fence)
  }
  const target = fence.mode === 'trash' ? trash && original : !trash && detached
  if (p.deleted) {
    if (target) {
      checked()
      if (fence.pending) save(fenceKey, { ...fence, pending: false, version: current.version })
      else if (fence.version !== current.version) return conflict()
      return true
    }
    if (!original || trash) return conflict()
    if (!fence.pending) {
      checked()
      store.patch(id, { deleted: 0 })
      save(fenceKey, null)
      changed(id)
      return true
    }
    if (current.version !== prior.parentVersion || file.version !== prior.version) return conflict()
    checked()
    const updated = await write('items', {
      key: current.key,
      version: current.version,
      ...(fence.mode === 'trash' ? { deleted: 1 } : { collections: b.external }),
    })
    check(
      fence.mode === 'trash'
        ? !!updated.data.deleted
        : signature(memberships(updated)) === signature(b.external),
    )
    save(fenceKey, { ...fence, pending: false, version: updated.version })
    return true
  }
  if (target) {
    if (fence.version !== current.version) return conflict()
    checked()
    const updated = await write('items', {
      key: current.key,
      version: current.version,
      ...(fence.mode === 'trash' ? { deleted: 0 } : { collections: b.members }),
    })
    check(!updated.data.deleted && signature(memberships(updated)) === signature(b.members))
    if (prior.file !== current.key) items.set(prior.file, await client.item('items', prior.file))
  } else if (!original || trash) return conflict()
  checked()
  save(fenceKey, null)
  // Restoring a parent also reveals its hidden children. Wait for a fresh
  // catalog before merging notes. An empty pre-restore list proves nothing.
  return true
}
module.exports = { binding, transition, signature }
