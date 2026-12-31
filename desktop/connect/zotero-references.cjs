'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')
const { isDeepStrictEqual: equal } = require('node:util')
const { serverId } = require('./zotero.cjs')
const {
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
} = require('./zotero-links.cjs')

function libraryID(store) {
  const file = fs.realpathSync(path.join(store.root, 'library.sqlite'))
  const { dev, ino, birthtimeMs } = fs.statSync(file)
  return createHash('sha256')
    .update(JSON.stringify([file, dev, ino, birthtimeMs]))
    .digest('hex')
}
function subset(record) {
  return Object.fromEntries(
    [...fields, 'key', 'parent', 'server', 'version', 'parentVersion'].map((k) => [k, record[k]]),
  )
}

function createReferences({ store, client, config, set, send, changed }) {
  let grant,
    closed = false,
    timer,
    scheduled
  const library = catalog(store)
  const cache = new Map(),
    pending = new Map()
  if (store && config().referenceWatch) {
    const { library, server } = config().referenceWatch
    try {
      if (serverId(server) && library === libraryID(store)) grant = server
    } catch {} // A moved library must be authorized separately.
  }
  function clearMismatch(id) {
    if (store?.get(mismatch(id))) store.db.prepare('DELETE FROM settings WHERE key=?').run(mismatch(id))
  }
  function invalidate(id, purge = false) {
    if (scheduled === id) clearTimeout(timer)
    pending.get(id)?.abort()
    pending.delete(id)
    cache.delete(id)
    if (purge && !store?.item(id)) clearMismatch(id)
  }
  function reset() {
    library.clear()
    clearTimeout(timer)
    scheduled = null
    for (const controller of pending.values()) controller.abort()
    pending.clear()
    cache.clear()
  }
  function close() {
    closed = true
    reset()
    client.disconnect()
  }
  function disable() {
    grant = null
    reset()
    client.disconnect()
    if (config().referenceWatch) set({ referenceWatch: null })
  }
  function enable({ paper, allow }) {
    const { link } = read(store, paper)
    if (!link.server || link.relinked || allow !== true || (grant && grant !== link.server))
      throw Error('请先核对连接的 Zotero 资料库。 · Check the linked Zotero library first.')
    set({ referenceWatch: { library: libraryID(store), server: link.server } })
    grant = link.server
    return detail({ paper })
  }
  function get(row) {
    const item = cache.get(row.id)
    if (item && equal(item.before, row)) return item
  }
  const status = (row) => (pending.has(row.id) ? 'checking' : get(row)?.plan.state || 'new')
  function overview(options) {
    return { ...list(library.entries(), options, status), watching: !!grant }
  }
  const hasParent = (item) =>
    !!item?.next?.parent &&
    !item.plan.block &&
    (item.plan.proof || (!item.plan.uncertain && !item.before.link.relinked))
  function detail({ paper }) {
    const row = read(store, paper)
    const { link } = row
    const item = get(row)
    const plan = item?.plan
    return {
      id: paper,
      title: row.title,
      author: row.author,
      saved: subset(link),
      legacy: !link.server,
      mismatch: item?.next ? !!plan.mismatch : store.get(mismatch(paper)) === true,
      watch:
        !link.server || link.relinked ? 'manual' : grant === link.server ? 'on' : grant ? 'other' : 'off',
      status: status(row),
      siblings: related(library.entries(), row),
      ...(item && {
        at: item.at,
        ticket: item.ticket,
        error: item.error,
        ...(item.next && {
          current: subset(item.next),
          changes: plan.changes,
          block: plan.block,
          eligible: plan.eligible,
          fileChanged: plan.fileChanged,
          proof: plan.proof,
          file: item.file,
          hasParent: hasParent(item),
          alternatives: item.alternatives?.map(({ key, filename, fileModified }) => ({
            key,
            filename,
            fileModified,
          })),
          alternative: item.alternative,
        }),
      }),
    }
  }
  function remember(before, value) {
    cache.delete(before.id)
    cache.set(before.id, { before, at: Date.now(), ticket: randomUUID(), ...value })
    if (cache.size > 96) cache.delete(cache.keys().next().value)
  }
  // A request may cross a local edit, trash, disconnect, or a second check.
  // Validate exactly the displayed desk fields and the signed-off source;
  // unrelated reading progress and notes should continue independently.
  async function execute(before, work, background = false) {
    const id = before.id,
      controller = new AbortController()
    pending.get(id)?.abort()
    pending.set(id, controller)
    const current = () => {
      if (closed || pending.get(id) !== controller || !equal(before, read(store, id))) throw Error(stale)
    }
    try {
      await work(controller.signal, current)
    } catch (e) {
      if (pending.get(id) === controller && e.code !== 'PICKER_CANCELLED')
        remember(before, { plan: { state: 'error' }, error: e.message })
      if (!background) throw e
    } finally {
      if (pending.get(id) === controller) {
        pending.delete(id)
        // The user can move to another screen while a manual comparison
        // runs too. Invalidate any list reopened during the operation.
        if (!closed) send?.({ type: 'references', paper: id })
      }
    }
    if (!background) return detail({ paper: id })
  }
  function check({ paper }, background = false) {
    const before = read(store, paper)
    return execute(
      before,
      async (signal, current) => {
        const next = await client.reference(before.link, signal)
        current()
        const plan = review(before, next, false)
        if (!plan.block && store.get(mismatch(paper))) {
          plan.mismatch = true
          plan.state = 'verify'
        }
        remember(before, { next, plan })
      },
      background,
    )
  }
  function opened(id) {
    if (!grant || closed) return
    clearTimeout(timer)
    scheduled = id
    // Rapid page-to-page transitions generate at most one request for the
    // paper the reader settled on. This callback never delays the PDF read.
    timer = setTimeout(() => {
      scheduled = null
      if (!grant || closed || pending.has(id)) return
      try {
        const before = read(store, id),
          item = get(before)
        if (before.link.server !== grant || before.link.relinked) return
        if (item && Date.now() - item.at < 600000) return
        check({ paper: id }, true).catch(() => {})
      } catch {} // Ordinary, unlinked papers are expected.
    }, 450)
    timer.unref()
  }
  function fromPreview(paper, ticket) {
    const before = read(store, paper)
    const item = get(before)
    if (!item?.next || item.ticket !== ticket || pending.has(paper) || item.plan.block) throw Error(stale)
    return item
  }
  async function backlink({ paper, key, server }) {
    const before = read(store, paper)
    const link = before.link
    if (key !== parent(link) || serverId(server) !== serverId(link.server)) throw Error(stale)
    const next = await client.reference(link)
    if (closed || !equal(before, read(store, paper))) throw Error(stale)
    const plan = compare(link, next)
    const item = get(before)
    if (plan.block || (plan.uncertain && !(item?.plan.proof && equal(item.next, next))))
      throw Error('请先在「已关联论文」核对来源。 · Confirm the source in Linked papers first.')
    // The GET above already checked the active server, item and parent.
    return client.backlink({ key: parent(link) })
  }
  function apply({ paper, ticket, desk }) {
    const { before, next, plan } = fromPreview(paper, ticket)
    if (plan.state !== 'ready') throw Error(stale)
    return execute(before, async (signal, current) => {
      const fresh = await client.reference(before.link, signal)
      if (!equal(next, fresh)) throw Error(stale)
      store.tx(() => {
        current()
        const item = store.item(paper)
        // Only explicit decisions about a changed title or author grant
        // inclusion as a separate source field in a synced reading note.
        const accepted = ['title', 'author'].filter(
          (field) =>
            plan.changes.includes(field) ||
            (Array.isArray(before.link.accepted) && before.link.accepted.includes(field)),
        )
        const metadata = { ...item.metadata, zotero: { ...plan.link, accepted } }
        if (desk === true) {
          for (const key of plan.eligible) item[key] = plan.link[key]
          if (plan.eligible.length) metadata.manual = true
        }
        // Do not raise an old paper to the top of "recently read".
        store.db
          .prepare('UPDATE papers SET title=?,author=?,metadata=? WHERE id=?')
          .run(item.title, item.author, JSON.stringify(metadata), paper)
      })
      const after = read(store, paper)
      remember(after, { next, plan: review(after, next, plan.proof) })
      changed?.(paper)
    })
  }
  function alternatives({ paper, ticket }) {
    const item = fromPreview(paper, ticket)
    if (!hasParent(item)) throw Error(stale)
    const { before, next, plan, file } = item
    return execute(before, async (signal, current) => {
      if (!equal(await client.reference(before.link, signal), next)) throw Error(stale)
      const options = await client.alternatives(next, signal)
      current()
      remember(before, { next, plan, file, alternatives: options })
    })
  }
  function verify({ paper, ticket, add, other }) {
    const item = fromPreview(paper, ticket)
    const { before, next } = item
    const selected = other === undefined ? next : item.alternatives?.find((file) => file.key === other)
    if (!selected) throw Error(stale)
    const previous = other ? (item.alternative?.key === other ? item.alternative : null) : item.file
    return execute(before, async (signal, current) => {
      const { bytes, sha256, relinked, ...source } = await client.attachment(
        selected,
        signal,
        selected,
        add === true,
      )
      // A supplementary file may still be on the same parent even after
      // the original has moved. Revalidate both ends before adding a copy.
      if (other && !equal(await client.reference(before.link, signal), next)) throw Error(stale)
      current()
      if (!equal(selected, source) || (add === true && previous && previous.id !== sha256))
        throw Error(stale)
      if (relinked) throw Error('请选择 Zotero 提示的原附件。 · Choose the file identified by Zotero.')
      if (!other && sha256 === paper) {
        clearMismatch(paper)
        remember(before, { next, plan: review(before, next, true) })
        return
      }
      if (!other) store.set(mismatch(paper), true)
      const existing = store.item(sha256)
      let added = false
      if (add === true && !existing) {
        const original = store.item(paper)
        const incoming = store.importPDF(bytes, source.title + '.pdf', {
          title: source.title,
          author: source.author,
          manual: true,
          folder: original.metadata.folder,
          zotero: { ...source, sha256, relinked: false, comparedWith: paper },
        })
        if (incoming.id !== sha256) throw Error(stale)
        added = true
      }
      // Never relabel, undelete or carry notes over to another PDF.
      const file = { id: sha256, added, existing: !!existing, trashed: !!existing?.deleted }
      if (other) {
        // A supplement does not supersede the selected attachment, prove
        // its bytes or make the current paper's source ambiguous.
        remember(before, {
          next,
          plan: item.plan,
          file: item.file,
          alternatives: item.alternatives,
          alternative: { ...file, key: other, same: sha256 === paper },
        })
      } else {
        remember(before, { next, plan: { ...review(before, next, false), state: 'different' }, file })
      }
    })
  }
  // An ordinary import of an already known PDF must not bypass review of
  // a changed citation, a move to another profile or a conflicting parent.
  function importable(file) {
    const prior = store?.item(file.sha256)?.metadata?.zotero
    if (!prior) return file
    const change = compare(checked(file.sha256, prior), file)
    if (
      change.block ||
      change.fileChanged ||
      change.changes.length ||
      (prior.server || '') !== file.server ||
      !!prior.relinked !== !!file.relinked
    )
      throw Error(conflict)
    return { ...file, ...prior, bytes: file.bytes }
  }
  return {
    overview,
    detail,
    backlink,
    check,
    apply,
    verify,
    alternatives,
    enable,
    disable,
    opened,
    invalidate,
    reset,
    close,
    importable,
  }
}
module.exports = { createReferences }
