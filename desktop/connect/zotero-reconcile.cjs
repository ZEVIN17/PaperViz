'use strict'
const { randomUUID, createHash } = require('node:crypto')
const fs = require('node:fs')
const { setImmediate: yieldIO } = require('node:timers/promises')
const { check, digest, receive, stamp } = require('./zotero-transfer.cjs')
const life = require('./zotero-life.cjs')
const { entry } = require('./zotero.cjs')
const {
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
} = require('./zotero-catalog.cjs')

const fingerprint = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const localData = (p) => [
  p.title,
  p.author,
  p.metadata.folder || '',
  p.metadata.manual,
  p.metadata.zotero,
  p.metadata.zoteroCitation,
  p.metadata.bibliography,
]
const members = (r) => r.data.collections || []
const eligible = (p) => p && !p.deleted && !p.metadata.guide && !p.metadata.sample
const short = (p) => [p.title, p.author].filter(Boolean).join(' · ')
const rowID = (r) => r.data.parentItem || r.key

// Synchronize the direct children of the selected collection only. A PaperViz
// paper has one primary folder. Additional memberships remain owned by Zotero.
async function reconcile({
  incremental,
  store,
  client,
  collection,
  scope,
  cache,
  signal,
  journal,
  preview,
  progress,
  changed,
  decisions,
  guard,
}) {
  const { items, collections } = cache
  const managed = scope.mode === 'manage' && !!scope.grant
  const limited = scope.range === 'collection'
  const root = collection.key
  let version = cache.version
  const stats = {
    new: 0,
    attach: 0,
    reuse: 0,
    pull: 0,
    bytes: 0,
    folders: 0,
    updated: 0,
    done: 0,
    total: 0,
    issues: [],
  }
  const get = (k) => journal.get(k)
  const save = (k, v) => {
    if (!preview) {
      guard()
      journal.put(k, v)
    }
  }
  function issue(id, code, title, other = '', choices = [], context = null) {
    const ticket = fingerprint([id, code, title, other, context])
    const choice = decisions.get(ticket)
    if (choices.includes(choice)) return choice
    stats.issues.push({ ticket, id, code, title, other, choices })
  }
  async function write(kind, data) {
    guard()
    const result = await client.write(kind, data, version)
    guard()
    version = result.version
    const r = result.row
    const map = kind === 'items' ? items : collections
    if (r.data.deleted) map.delete(r.key)
    else map.set(r.key, r)
    return r
  }
  const current = () => store.get('folders') || []
  let folders = current()
  const child = [...collections.values()].filter((r) => r.data.parentCollection === root)
  const byKey = new Map(),
    byFolder = new Map(),
    blocked = new Set()
  const names = group(child, (r) => [fold(r.data.name)])
  const localNames = group(folders, (f) => [fold(f.name)])
  function setFolders(next) {
    guard()
    check(equal(current(), folders))
    store.set('folders', next)
    folders = next
    changed()
  }
  function mapFolder(f, r) {
    byKey.set(r.key, f.id)
    byFolder.set(f.id, r.key)
    save('c:' + r.key, { id: f.id, name: r.data.name })
    save('f:' + f.id, { key: r.key, name: f.name })
  }
  if (scope.folders) {
    for (const f of folders) {
      if (limited && !get('f:' + f.id) && !names.get(fold(f.name))) continue
      const prior = get('f:' + f.id)
      const candidates = names.get(fold(f.name)) || []
      let r = prior ? collections.get(prior.key) : candidates[0]
      if (
        !f.name.trim() ||
        (!prior &&
          (candidates.length > 1 ||
            localNames.get(fold(f.name))?.length > 1 ||
            (r && get('c:' + r.key)))) ||
        (prior && r?.data.parentCollection !== root)
      ) {
        issue('f:' + f.id, 'folder', f.name)
        blocked.add(f.id)
        continue
      }
      if (!r) {
        stats.folders++
        if (preview) continue
        check(equal(current(), folders))
        r = await write('collections', { name: f.name, parentCollection: root })
        check(r.data.name === f.name && r.data.parentCollection === root)
      }
      if (r.data.name !== f.name) {
        const direction =
          prior && prior.name === r.data.name
            ? 'push'
            : prior && prior.name === f.name
              ? 'pull'
              : issue('f:' + f.id, 'rename', f.name, r.data.name, ['push', 'pull'], [r.key, r.version])
        if (!direction) {
          blocked.add(f.id)
          continue
        }
        if (!preview) {
          if (direction === 'push') {
            check(equal(current(), folders))
            r = await write('collections', {
              key: r.key,
              version: r.version,
              name: f.name,
              parentCollection: root,
            })
          } else setFolders(folders.map((x) => (x.id === f.id ? { ...x, name: r.data.name } : x)))
        }
      }
      mapFolder(
        folders.find((x) => x.id === f.id),
        r,
      )
    }
    for (const r of child) {
      if (byKey.has(r.key) || get('c:' + r.key) || localNames.has(fold(r.data.name))) continue
      if (names.get(fold(r.data.name))?.length !== 1) {
        issue('c:' + r.key, 'folder', r.data.name)
        continue
      }
      stats.folders++
      const f = { id: randomUUID(), name: r.data.name, color: '#ba693e' }
      if (!preview) setFolders([...folders, f])
      mapFolder(f, r)
    }
  }
  const insideKey = (k) => k === root || byKey.has(k)
  const inside = (r) => members(r).some(insideKey)
  const children = managed ? group([...items.values()], (r) => [r.data.parentItem]) : new Map()
  const pendingTrash = new Set()
  if (managed && scope.deletions && !preview) {
    for (const row of store.db.prepare('SELECT id FROM papers WHERE deleted<>0').all()) {
      if (get('p:' + row.id)?.bound?.grant === scope.grant) pendingTrash.add(row.id)
    }
  }
  const folderOf = (r, preferred) => {
    const ids = members(r)
      .map((k) => byKey.get(k))
      .filter(Boolean)
    return ids.includes(preferred) ? preferred : ids[0] || ''
  }
  const rows = []
  const page = store.db.prepare('SELECT substr(body,1,3400) AS body FROM pages WHERE paper=? AND num=1')
  const list = store.db.prepare(
    'SELECT rowid,* FROM papers WHERE deleted=0 AND rowid>? ORDER BY rowid LIMIT 250',
  )
  let after = -1
  for (;;) {
    const batch = list.all(after)
    if (!batch.length) break
    for (const row of batch) {
      row.metadata = JSON.parse(row.metadata)
      if (!eligible(row)) continue
      if (
        limited &&
        !get('p:' + row.id) &&
        !inside(
          items.get(
            row.metadata.zotero?.parent || row.metadata.zotero?.key || row.metadata.zoteroCitation?.key,
          ) || { data: {} },
        )
      )
        continue
      if (!row.metadata.zotero && !row.metadata.bibliography && !row.metadata.doi) {
        const text = page.get(row.id)?.body || ''
        const ids = new Set(
          [...text.matchAll(/(?:\bdoi\s*:\s*|https?:\/\/(?:dx\.)?doi\.org\/)(10\.\d{4,9}\/[^\s<>"`]+)/gi)]
            .map((m) => doi(m[1].replace(/[.,;]+$/, '')))
            .filter(Boolean),
        )
        if (ids.size === 1) row.detectedDOI = [...ids][0]
      }
      rows.push(row)
    }
    after = batch.at(-1).rowid
    await yieldIO()
    guard()
  }
  const ix = index(items)
  // Newly saved Zotero PDFs (particularly before a cloud sync) can have
  // no md5. Compare actual approved files before creating any parent.
  // The cached digest is scoped to the server, file version and inode stamp.
  const proofs = new Map()
  if (rows.some((p) => !p.metadata.zotero)) {
    for (const file of ix.files) {
      if ((managed || limited) && !inside(items.get(rowID(file)) || { data: {} })) continue
      if (file.data.md5 || !['imported_file', 'imported_url'].includes(file.data.linkMode)) continue
      try {
        const source = await client.source(file)
        const key = 'proof:' + file.key
        const stat = await fs.promises.lstat(source, { bigint: true })
        check(stat.isFile() && stat.nlink === 1n, 'file')
        let proof = get(key)
        if (!proof || proof.stamp !== stamp(stat) || proof.version !== file.version) {
          const info = await digest(source, signal)
          proof = { stamp: info.stamp, id: info.id, md5: info.md5, version: file.version }
          save(key, proof)
        }
        proofs.set(file.key, proof)
        if (!ix.byMD5.has(proof.md5)) ix.byMD5.set(proof.md5, [])
        ix.byMD5.get(proof.md5).push(file)
      } catch (e) {
        guard()
        if (!['ENOENT', 'storage', 'missing', 'file', 'request'].includes(e.code)) throw e
      }
    }
  }
  const localTitles = group(rows, (p) => [fold(p.title)])
  const localDOIs = group(rows, (p) => [doi(citation(p).DOI)])
  const occupied = new Set(),
    held = new Set()
  const inbound = ix.parents.filter(inside)
  stats.total = rows.length + inbound.length
  const tick = async () => {
    stats.done++
    if (stats.done % 24 === 0) {
      progress(stats)
      await yieldIO()
      guard()
    }
  }
  const ensure = (p) => {
    guard()
    const now = store.item(p.id)
    check(eligible(now) && equal(localData(now), localData(p)) && equal(folders, current()))
    return now
  }
  function bind(p, parent, file, patch = {}) {
    const link = reference(parent, file, p.id, collection.server)
    const now = ensure(p)
    const previous = now.metadata.zotero
    const next = { ...now.metadata, zotero: { ...previous, ...link }, ...patch.metadata }
    if (!previous && now.metadata.zoteroCitation?.key === parent.key) delete next.zoteroCitation
    const title = patch.title ?? now.title,
      author = patch.author ?? now.author
    if (!equal(next, now.metadata) || title !== now.title || author !== now.author) {
      store.db
        .prepare('UPDATE papers SET title=?,author=?,metadata=? WHERE id=?')
        .run(title, author, JSON.stringify(next), p.id)
      changed(p.id)
      stats.updated++
    }
    save('p:' + p.id, {
      parent: parent.key,
      file: file.key,
      added: link.added,
      parentAdded: link.parentAdded,
      title,
      author,
      folder: next.folder || '',
      parentVersion: parent.version,
      remote: short(link),
      ...(managed && {
        bound: life.binding(store, scope, store.item(p.id), parent, file, insideKey, children, collections),
        localBib: next.bibliography || {},
        remoteBib: require('./zotero-bibliography.cjs').read(parent),
      }),
      remoteFolder: folderOf(parent, next.folder),
      md5: file.data.md5 || '',
      version: file.version,
    })
    save('a:' + file.key, p.id)
  }

  async function outgoing(p, match) {
    const { id, metadata: m } = p
    const prior = get('p:' + id)
    const link = m.zotero || m.zoteroCitation
    const localFolder = m.folder || ''
    if (managed && scope.deletions && !preview) {
      const handled = await life.transition({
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
      })
      if (handled || p.deleted) return
    }
    if (blocked.has(localFolder)) return
    let approved = false
    if (
      link &&
      (link.sha256 !== id ||
        (link.server && link.server !== collection.server) ||
        (link.user && collection.user && link.user !== collection.user))
    ) {
      return issue(id, 'foreign', p.title)
    }
    const key = prior?.parent || link?.parent || link?.key || match?.parent
    let parent = items.get(key)
    const oldFile = prior?.file || m.zotero?.key || match?.file
    let file = items.get(oldFile)
    if (oldFile) occupied.add(oldFile)
    if (
      parent &&
      !oldFile &&
      m.zoteroCitation &&
      !inside(parent) &&
      !members(parent).includes(m.zoteroCitation.collection)
    )
      return issue(id, 'removed', p.title)
    if (
      (key && !parent) ||
      (oldFile && (!isPDF(file) || rowID(file) !== key)) ||
      (prior &&
        (!inside(parent) ||
          (prior.added && prior.added !== file.data.dateAdded) ||
          (prior.parentAdded && prior.parentAdded !== parent.data.dateAdded)))
    ) {
      return issue(id, 'removed', p.title)
    }
    if (prior && link && (prior.file !== m.zotero?.key || prior.parent !== (link.parent || link.key)))
      return issue(id, 'foreign', p.title)
    if (
      incremental &&
      !managed &&
      prior &&
      m.zotero &&
      prior.version === file.version &&
      prior.parentVersion === parent.version &&
      prior.folder === localFolder &&
      prior.title === p.title &&
      prior.author === p.author &&
      (!scope.folders || !localFolder || byFolder.has(localFolder))
    ) {
      stats.reuse++
      return
    }
    const data = citation(p)
    const source = store.file(id)
    const stat = await fs.promises.lstat(source, { bigint: true })
    check(stat.isFile() && stat.nlink === 1n, 'file')
    const known = get('h:' + id)
    let info
    if (known?.stamp === stamp(stat)) info = known
    else {
      info = await digest(source, signal)
      check(info.id === id, 'file')
      save('h:' + id, { md5: info.md5, stamp: info.stamp, size: info.size })
    }
    const matching = ix.byMD5.get(info.md5) || []
    const tagged = ix.byTag.get(tag(id)) || []
    if (tagged.length > 1 || (!file && matching.length > 1)) return issue(id, 'duplicate', p.title)
    if (parent && m.zoteroCitation && !m.zotero && !marked(parent, id)) return issue(id, 'foreign', p.title)
    if (!parent) parent = tagged[0]
    if (parent && tagged.length && tagged[0].key !== parent.key) return issue(id, 'duplicate', p.title)
    if (!key && parent && !inside(parent) && !matching.length) return issue(id, 'removed', p.title)
    if (matching.length === 1 && !file) {
      file = matching[0]
      if (parent && rowID(file) !== parent.key) return issue(id, 'duplicate', p.title)
      parent = items.get(rowID(file))
      if (!parent) return issue(id, 'missing', p.title)
    }
    if (!parent) {
      const possible = [
        ...new Set([...(ix.byDOI.get(doi(data.DOI)) || []), ...(ix.byTitle.get(fold(p.title)) || [])]),
      ]
      if (possible.length) {
        possible.forEach((r) => held.add(r.key))
        if (possible.length !== 1 || isPDF(possible[0])) return issue(id, 'duplicate', p.title)
        const hit = possible[0]
        const choice = issue(
          id,
          'candidate',
          short(p),
          short(entry(hit)),
          ['attach', 'separate'],
          [hit.key, hit.version, ix.children.get(hit.key)?.map((f) => [f.key, f.version])],
        )
        if (!choice) return
        if (choice === 'attach') parent = hit
        approved = true
      }
    }
    if (
      !parent &&
      !approved &&
      ((localTitles.get(fold(p.title))?.length || 0) > 1 || (localDOIs.get(doi(data.DOI))?.length || 0) > 1)
    ) {
      if (!issue(id, 'duplicate', short(p), '', ['separate'], [data.DOI])) return
    }
    if (!parent && p.detectedDOI && !approved) {
      const choice = issue(id, 'doi', p.title, p.detectedDOI, ['useDOI', 'skipDOI'])
      if (!choice) return
      if (choice === 'skipDOI') {
        delete data.DOI
        data.itemType = 'document'
      }
    }
    if (parent) {
      const children = ix.children.get(parent.key) || []
      const pending = children.filter((r) => marked(r, id) && !r.data.md5)
      const intent = get('pending:' + id)
      if (
        !file &&
        pending.length === 1 &&
        (pending[0].key === intent?.key ||
          (intent?.parent === parent.key && pending[0].data.filename === intent.name))
      ) {
        file = pending[0]
        save('pending:' + id, { key: file.key })
      }
      if (!file && children.length) {
        held.add(parent.key)
        if (pending.length) return issue(id, 'waiting', p.title)
        if (
          !approved &&
          !issue(
            id,
            'edition',
            short(p),
            short(entry(parent)),
            ['attach'],
            children.map((r) => [r.key, r.version]),
          )
        )
          return
        approved = true
      }
    }
    if (parent && !inside(parent) && (managed || limited)) {
      if (
        limited ||
        !issue(id, 'outside', short(p), short(entry(parent)), ['link'], [parent.key, parent.version])
      )
        return
    }
    if (file) {
      occupied.add(file.key)
      if (file.data.md5 && file.data.md5 !== info.md5)
        return issue(id, 'editionChanged', short(p), file.data.filename)
      if (!file.data.md5 && get('pending:' + id)?.key !== file.key) {
        if (client.web && !proofs.has(file.key) && !prior) return issue(id, 'waiting', short(p))
      }
      if (
        (!prior || prior.version !== file.version || prior.md5 !== (file.data.md5 || '')) &&
        get('pending:' + id)?.key !== file.key
      ) {
        const proof = proofs.get(file.key) || (await digest(await client.source(file), signal))
        check(proof.id === id, 'editionChanged')
      }
    }
    const folder = byFolder.get(localFolder)
    let targetFolder = folder
    const patch = {}
    let remote = {}
    if (parent) {
      const meta = entry(parent)
      // A previous PaperViz citation-only export is safe to fill in when its
      // backlink and tag still match and the user supplied publication data.
      if (
        m.zoteroCitation &&
        marked(parent, id) &&
        parent.data.itemType === 'document' &&
        parent.data.url === 'paperviz://open/' + id + '?page=1' &&
        m.bibliography &&
        data.itemType !== 'document'
      ) {
        for (const k of [
          'itemType',
          'date',
          'publicationTitle',
          'proceedingsTitle',
          'volume',
          'issue',
          'pages',
          'DOI',
        ]) {
          if (data[k] && (k === 'itemType' || !parent.data[k])) remote[k] = data[k]
        }
      }
      const fields = ['title', 'author'].filter((k) => p[k] !== meta[k])
      if (fields.length && !isPDF(parent)) {
        const localChanged = prior && fields.some((k) => p[k] !== prior[k])
        const remoteChanged = prior && prior.remote !== short(meta)
        let choice
        if (prior && !localChanged && !remoteChanged) choice = 'keep'
        else if (prior && remoteChanged && !localChanged && (!m.manual || managed)) choice = 'pull'
        else if (
          managed &&
          prior &&
          localChanged &&
          !remoteChanged &&
          parent.data.itemType !== 'attachment' &&
          (!fields.includes('author') ||
            !(parent.data.creators || []).some((c) => c.firstName || c.lastName))
        )
          choice = 'push'
        else if (
          prior &&
          localChanged &&
          !remoteChanged &&
          marked(parent, id) &&
          !fields.includes('author')
        )
          choice = 'push'
        else if (approved) choice = 'keep'
        else if (!prior && !m.manual && !marked(parent, id)) choice = 'pull'
        else
          choice = issue(
            id,
            'metadata',
            short(p),
            short(meta),
            ['keep', 'pull', 'push'],
            [parent.key, parent.version],
          )
        if (!choice) return
        if (choice === 'pull') {
          if (meta.title) patch.title = meta.title
          if (meta.author) patch.author = meta.author
        } else if (choice === 'push') {
          if (fields.includes('title')) remote.title = p.title
          if (fields.includes('author'))
            remote.creators = [
              ...creators(p.author),
              ...(parent.data.creators || []).filter((c) => c.creatorType !== 'author'),
            ]
        }
      }
      if (managed && inside(parent) && !isPDF(parent)) {
        const result = require('./zotero-bibliography.cjs').merge(p, parent, prior, issue)
        if (!result) return
        if (result.local) patch.metadata = { bibliography: result.local }
        Object.assign(remote, result.remote)
      }
      if (scope.folders) {
        const from = folderOf(parent, prior?.remoteFolder || localFolder)
        if (!approved && from !== localFolder && (prior ? prior.remoteFolder !== from : !!from)) {
          const action =
            (prior && localFolder !== prior.folder) || (!prior && localFolder)
              ? issue(
                  id,
                  'move',
                  folders.find((x) => x.id === localFolder)?.name || '—',
                  folders.find((x) => x.id === from)?.name || '—',
                  ['pull', 'push'],
                  [parent.key, parent.version, localFolder, from],
                )
              : 'pull'
          if (!action) return
          if (action === 'pull') {
            patch.metadata = { ...patch.metadata, folder: from || null }
            targetFolder = byFolder.get(from)
          }
        }
      }
      const prev = byFolder.get(prior?.folder)
      const before = members(parent)
      const after = before.filter((k) => !(prev && k === prev && prev !== targetFolder))
      if (targetFolder && !after.includes(targetFolder)) after.push(targetFolder)
      if (!after.some((k) => k === root || byKey.has(k))) after.push(root)
      if (!equal(before, after)) remote.collections = after
    }
    if (parent && !file) held.add(parent.key)
    if (!parent) stats.new++
    else if (!file || (!file.data.md5 && get('pending:' + id)?.key === file.key)) stats.attach++
    else stats.reuse++
    if (!file || (!file.data.md5 && get('pending:' + id)?.key === file.key)) stats.bytes += info.size
    if (preview) return
    ensure(p)
    if (!parent) {
      parent = await write('items', { ...data, collections: [targetFolder || root] })
      check(marked(parent, id) && inside(parent))
      ix.byTitle.set(fold(p.title), [parent])
      if (data.DOI) ix.byDOI.set(doi(data.DOI), [parent])
    } else if (Object.keys(remote).length) {
      parent = await write('items', { key: parent.key, version: parent.version, ...remote })
      check(inside(parent))
    }
    if (!file) {
      ensure(p)
      const name = 'PaperViz-' + id.slice(0, 16) + '.pdf'
      save('pending:' + id, { parent: parent.key, name })
      file = await write('items', {
        itemType: 'attachment',
        parentItem: parent.key,
        linkMode: 'imported_file',
        title: 'PDF',
        contentType: 'application/pdf',
        filename: name,
        tags: [{ tag: tag(id) }],
      })
      check(rowID(file) === parent.key && marked(file, id) && file.data.linkMode === 'imported_file')
      save('pending:' + id, { key: file.key })
    }
    if (!file.data.md5 && get('pending:' + id)?.key === file.key) {
      ensure(p)
      if (!info.verify) info = await digest(source, signal)
      check(info.id === id, 'file')
      ensure(p)
      const result = await client.upload(file, source, info)
      file = result.row
      version = result.version
      items.set(file.key, file)
      parent = await client.item('items', parent.key)
      check(inside(parent))
    }
    if (managed && scope.shareNotes) {
      await require('./zotero-writing.cjs').synchronize({
        p,
        store,
        parent,
        file,
        items,
        children,
        inspect: async (k) => {
          try {
            return await client.item('items', k, true)
          } catch (e) {
            if (e.code !== 'missing') throw e
          }
        },
        write,
        issue,
        get,
        save,
        guard: () => ensure(p),
        changed,
        scope,
      })
    }
    bind(p, parent, file, patch)
    if (get('pending:' + id)) save('pending:' + id, null)
  }
  async function attempt(id, title, fn) {
    try {
      await fn()
    } catch (e) {
      guard()
      if (
        [
          'ENOENT',
          'storage',
          'file',
          'editionChanged',
          'duplicate',
          'missing',
          'EEXIST',
          'ENOSPC',
        ].includes(e.code)
      ) {
        issue(id, e.code === 'ENOENT' ? 'waiting' : e.code, title)
      } else throw e
    }
  }
  for (const id of pendingTrash) {
    const p = store.item(id)
    if (p?.deleted) await attempt(id, p.title, () => outgoing(p))
  }
  for (const p of rows) {
    await attempt(p.id, p.title, () => outgoing(p))
    await tick()
  }
  for (const parent of inbound) {
    if (!items.has(parent.key) || !inside(items.get(parent.key))) continue
    const files = ix.children.get(parent.key) || []
    const record = entry(parent)
    if (!files.length && !held.has(parent.key)) issue(parent.key, 'noPDF', record.title)
    for (const file of files) {
      if (occupied.has(file.key) || held.has(parent.key) || get('a:' + file.key)) continue
      const label = record.title + ' · ' + (file.data.filename || file.key)
      await attempt(file.key, label, async () => {
        if (
          files.length > 1 &&
          !issue(file.key, 'multiple', label, '', ['pull'], [parent.version, file.version])
        )
          return
        const source = await client.source(file)
        const info = await digest(source, signal)
        check(!file.data.md5 || file.data.md5 === info.md5, 'waiting')
        const existing = store.item(info.id)
        if (
          limited &&
          eligible(existing) &&
          !existing.metadata.zotero &&
          !existing.metadata.zoteroCitation &&
          !get('p:' + info.id)
        ) {
          // Byte identity is necessary, but linking still brings a formerly
          // private paper (and possibly its notes) into the approved set.
          if (
            !issue(
              file.key,
              'samePDF',
              label,
              short(existing),
              ['linkExisting'],
              [info.id, parent.version, file.version, scope.grant],
            )
          )
            return
          await outgoing(existing, { parent: parent.key, file: file.key })
          return
        }
        if (existing || get('p:' + info.id)) return issue(file.key, 'duplicate', label)
        const same = localTitles.get(fold(record.title)) || localDOIs.get(doi(record.doi))
        if (
          same &&
          files.length === 1 &&
          !issue(file.key, 'edition', label, short(same[0]), ['pull'], [file.version, info.id])
        )
          return
        stats.pull++
        stats.bytes += info.size
        if (preview) return
        await receive(store, source, signal, async (next, commit) => {
          check(next.id === info.id, 'file')
          const latest = await client.item('items', parent.key)
          const currentFile = await client.item('items', file.key)
          check(
            latest.version === parent.version &&
              inside(latest) &&
              currentFile.version === file.version &&
              rowID(currentFile) === parent.key,
          )
          guard()
          check(equal(current(), folders))
          const p = commit({
            title: record.title,
            author: record.author,
            manual: true,
            ...(managed && { bibliography: require('./zotero-bibliography.cjs').read(parent) }),
            folder: folderOf(parent) || null,
            zotero: reference(parent, file, info.id, collection.server),
          })
          bind(p, parent, file)
          changed(p.id)
        })
      })
    }
    await tick()
  }
  return stats
}
module.exports = { reconcile, fingerprint }
