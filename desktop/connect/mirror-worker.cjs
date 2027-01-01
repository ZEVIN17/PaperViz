'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { DatabaseSync } = require('node:sqlite')
const { parentPort, workerData } = require('node:worker_threads')
const { setImmediate: yieldTurn } = require('node:timers/promises')
const { target, read, merge, hash, section, vaultRoot, conflict, invalid } = require('./vault.cjs')
const { snapshot, render, nameOf, header, personal, isPaper } = require('./reading-note.cjs')
const { scope, catalog, saveAsset, publish, blocked } = require('./mirror-files.cjs')
const { sliceText } = require('../slice-text.cjs')
const { createRecovery } = require('./mirror-recovery.cjs')
const { library, vault, root, grant, cancelled } = workerData
const active = new Int32Array(cancelled)
const { key, zh, layout } = grant
const db = new DatabaseSync(library, { readOnly: true })
db.exec('PRAGMA busy_timeout=2500')
const ledger = new DatabaseSync(path.join(root, 'reading-notes.sqlite'))
ledger.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=2500;
CREATE TABLE IF NOT EXISTS notes(scope TEXT,paper TEXT,note TEXT,signature TEXT,digest TEXT,ids TEXT,
 external TEXT,updatedAt INTEGER,PRIMARY KEY(scope,paper));
CREATE TABLE IF NOT EXISTS backups(scope TEXT,paper TEXT,prior TEXT,stamp INTEGER,body TEXT,
 PRIMARY KEY(scope,paper,prior));`)
const known = ledger.prepare('SELECT * FROM notes WHERE scope=? AND paper=?')
const remember = ledger.prepare('INSERT OR REPLACE INTO notes VALUES(?,?,?,?,?,?,?,?)')
const recovery = createRecovery({ vault, key, ledger, remember, guard })
const status = new Map(),
  files = new Map()
function fingerprint(file) {
  const item = fs.lstatSync(file, { bigint: true, throwIfNoEntry: false })
  if (!item || !item.isFile() || item.nlink !== 1n) return null
  return [item.dev, item.ino, item.size, item.ctimeNs, item.mtimeNs].join(':')
}
let paths
function guard() {
  if (Atomics.load(active, 0) || scope(library, vault) !== key) throw blocked()
}
function saveVersion(paper, body) {
  ledger.exec('BEGIN IMMEDIATE')
  try {
    ledger
      .prepare('INSERT OR REPLACE INTO backups VALUES(?,?,?,?,?)')
      .run(key, paper, hash(body), Date.now(), body)
    ledger
      .prepare(
        `DELETE FROM backups WHERE scope=? AND paper=? AND rowid NOT IN
      (SELECT rowid FROM backups WHERE scope=? AND paper=? ORDER BY stamp DESC,rowid DESC LIMIT 3)`,
      )
      .run(key, paper, key, paper)
    ledger.exec('COMMIT')
  } catch (e) {
    ledger.exec('ROLLBACK')
    throw e
  }
}
function report(paper, state, note = '', updatedAt = 0, external = false, duplicateTitle) {
  const result = { paper, state, note, updatedAt, external }
  if (duplicateTitle) result.duplicateTitle = duplicateTitle
  const prev = status.get(paper)
  if (state === 'off') status.delete(paper)
  else status.set(paper, result)
  if (
    !prev ||
    prev.state !== state ||
    prev.note !== note ||
    prev.updatedAt !== updatedAt ||
    prev.duplicateTitle !== duplicateTitle ||
    prev.external !== external
  )
    parentPort.postMessage({ event: result })
  return result
}
const userText = (text, current) => text.slice(0, current.start) + text.slice(current.stop)
// A new ledger can start with a handwritten tail already in place. A
// matching baseline does not mean that the area below the block is empty.
function hasReflections(text, block) {
  const tail = text.slice(block.stop).trim()
  return !!tail && tail !== personal(true) && tail !== personal(false)
}
async function processPaper(paper, approval) {
  guard()
  const data = snapshot(db, paper, undefined, layout)
  const record = known.get(key, paper)
  if (!data) return report(paper, 'off')
  const interrupted = recovery.interrupted.get(paper)
  if (interrupted) return report(paper, interrupted.state, interrupted.note, record?.updatedAt || 0, true)
  if ((!layout || data.guide) && !record && !data.notes.length && !data.marks.length) return report(paper, 'off')
  if (!paths) paths = await catalog(vault, guard)
  if (paths.get(paper) === null)
    return report(paper, 'conflict', '', record?.updatedAt, true, data.title || paper.slice(0, 12))
  const note = paths.get(paper) || record?.note || nameOf(data)
  const fileName = await target(vault, note)
  const previous = await read(fileName)
  const fail = (state) => report(paper, state, note, record?.updatedAt || 0, true)
  if (previous.mode === null && (record || paths.has(paper))) return fail('missing')
  const current = section(previous.text, paper)
  if (previous.mode !== null && !current) return fail('conflict')
  const signature = hash(JSON.stringify(data))
  const unchanged = !!record && record.signature === signature && record.note === note
  const valid = !!current && current.valid && current.digest === record?.digest
  const hasImages = /(?:Attachments|Images)\//.test(current?.body)
  if (unchanged && valid && !approval && !hasImages) {
    files.set(note.normalize(), { paper, stamp: fingerprint(fileName) })
    const external =
      hash(userText(previous.text, current)) !== record.external || hasReflections(previous.text, current)
    return report(paper, 'synced', note, record.updatedAt, external)
  }
  const { body, assets, ids } = render(data, note, zh)
  if ((!layout || data.guide) && !ids.length && !record) return report(paper, 'off')
  const identifiers = new Set(ids)
  const removes = !!record && JSON.parse(record.ids).some((id) => !identifiers.has(id))
  const untrusted = current && (!current.valid || (record ? !valid : hash(body) !== current.digest))
  const authorized =
    approval &&
    approval.signature === signature &&
    approval.prior === hash(previous.text) &&
    approval.note === note
  if (approval && !authorized) return fail('conflict')
  if (!authorized && (removes || untrusted)) return fail(untrusted ? 'conflict' : 'paused')
  const eol = current?.eol || '\n'
  let after
  if (!current) {
    after = header(paper) + merge('', paper, body).patch + '\n\n' + personal(zh) + '\n\n'
  } else if (authorized && (removes || untrusted)) {
    const replacement = merge('', paper, body).patch.replaceAll('\n', eol)
    const old = [zh ? '## 已保留的上个版本' : '## Preserved previous version', current.body].join(eol + eol)
    after =
      previous.text.slice(0, current.start) +
      replacement +
      previous.text.slice(current.stop) +
      eol +
      old +
      eol
  } else {
    after = merge(previous.text, paper, body).after
  }
  const next = section(after, paper)
  if (!next?.valid) throw Error(conflict)
  for (const [relative, bytes] of assets) await saveAsset(vault, relative, bytes, guard)
  const written = previous.text !== after
  const stamp = written ? Date.now() : record?.updatedAt || Date.now()
  const outside = hash(userText(after, next))
  const args = [
    key,
    paper,
    note,
    signature,
    next.digest,
    JSON.stringify(ids),
    record?.external || outside,
    stamp,
  ]
  if (written) {
    // Obsolete work (including a delete) must not win after asynchronous I/O.
    const file = await target(vault, note, true)
    guard()
    if (signature !== hash(JSON.stringify(snapshot(db, paper, undefined, layout))))
      return report(paper, 'pending', note)
    if (previous.mode !== null) saveVersion(paper, previous.text)
    publish(file, previous, after, guard, (stage) => recovery.prepare(stage, args, previous, after))
    recovery.commit(args)
  } else if (!unchanged) remember.run(...args)
  paths.set(paper, note)
  files.set(note.normalize(), { paper, stamp: fingerprint(fileName) })
  const external = (!!record && outside !== record.external) || hasReflections(after, next)
  return { ...report(paper, 'synced', note, stamp, external), written }
}
async function handle(paper, approval) {
  try {
    return await processPaper(paper, approval)
  } catch (e) {
    const row = known.get(key, paper)
    const blockedEdit = [invalid, conflict].includes(e.message) || ['EEXIST', 'ELOOP'].includes(e.code)
    return report(paper, blockedEdit ? 'conflict' : 'offline', row?.note, row?.updatedAt, blockedEdit)
  }
}

let watcher, timer
const touched = new Set()
function takeEvents() {
  clearTimeout(timer)
  const changed = new Set()
  let scan = false
  for (const name of touched) {
    const entry = files.get(name)
    let stamp
    try {
      if (entry) stamp = fingerprint(path.join(vault, name))
    } catch {}
    if (!stamp || !entry) {
      scan = true
      break
    }
    if (stamp !== entry.stamp) changed.add(entry.paper)
  }
  touched.clear()
  return scan ? null : [...changed]
}
function flushEvents() {
  const papers = takeEvents()
  if (!papers || papers.length) parentPort.postMessage({ rescan: papers || true })
}
function watch() {
  if (watcher) return
  try {
    watcher = fs.watch(
      path.join(vault, 'PaperViz'),
      { recursive: true, persistent: false },
      (event, name) => {
        if (name && name.split(/[\\/]/).some((part) => part.startsWith('.'))) return
        // A folder rename can arrive without events for the files it contains.
        if (event !== 'rename' && name && !/\.(md|png|jpe?g)$/i.test(name)) return
        if (!name || /\.(png|jpe?g)$/i.test(name)) touched.add('')
        else touched.add('PaperViz/' + name.replaceAll('\\', '/').normalize())
        clearTimeout(timer)
        timer = setTimeout(flushEvents, 1200)
      },
    )
    watcher.on('error', () => {
      watcher?.close()
      watcher = null
    })
  } catch {}
}

async function synchronize(papers, ack = []) {
  await vaultRoot(vault)
  guard()
  await recovery.reconcile()
  // A local save is due sooner than the watcher debounce. Consume queued
  // changes before choosing a destination. Unknown paths can be duplicates.
  if (touched.size) {
    const changes = takeEvents()
    papers = papers && changes ? [...new Set([...papers, ...changes])] : null
  }
  if (!papers || !watcher) {
    watch()
    paths = await catalog(vault, guard)
    files.clear()
    const active = db
      .prepare(
        layout
          ? 'SELECT id AS paper FROM papers WHERE deleted=0'
          : `SELECT DISTINCT paper FROM records
      WHERE kind IN ('note','marks')`,
      )
      .all()
      .map((r) => r.paper)
    papers = [
      ...new Set([
        ...active,
        ...ack,
        ...recovery.interrupted.keys(),
        ...status.keys(),
        ...ledger
          .prepare('SELECT paper FROM notes WHERE scope=?')
          .all(key)
          .map((r) => r.paper),
      ]),
    ]
  }
  let written = 0,
    unchanged = 0,
    retryNeeded = false
  let visited = 0
  for (const id of papers) {
    if (++visited % 16 === 0) await yieldTurn()
    guard()
    const result = await handle(id)
    if (result.state === 'offline' || result.state === 'pending') retryNeeded = true
    if (result.written) written++
    else if (result.state === 'synced') unchanged++
  }
  const settled = ack.map(
    (paper) => status.get(paper) || { paper, state: 'off', note: '', updatedAt: 0, external: false },
  )
  return { written, unchanged, retryNeeded, settled }
}
// An editor may read only the text *after* the correct managed block.
// Do not turn a stale status into a path-based arbitrary Markdown reader.
async function additions(paper, note) {
  guard()
  if (!isPaper(paper)) throw Error(invalid)
  const entry = status.get(paper)
  const record = known.get(key, paper)
  if (entry?.state !== 'synced' || !entry.external || !note || entry.note !== note || record?.note !== note)
    throw Error(conflict)
  const file = await target(await vaultRoot(vault), record.note)
  const stamp = fingerprint(file)
  const current = await read(file)
  guard()
  if (
    !stamp ||
    stamp !== fingerprint(file) ||
    !db.prepare('SELECT 1 FROM papers WHERE id=? AND deleted=0').get(paper)
  )
    throw Error(conflict)
  const block = section(current.text, paper)
  if (!block?.valid || block.digest !== record.digest) throw Error(conflict)
  const tail = current.text.slice(block.stop).trim()
  const text = sliceText(tail, 0, 32768)
  return { paper, note, text, shortened: text.length < tail.length }
}
async function review(paper) {
  guard()
  if (!isPaper(paper)) throw Error(invalid)
  const entry = status.get(paper)
  const row = known.get(key, paper)
  if (entry?.duplicateTitle) {
    // Never choose or expose a candidate's body by its path. Only the
    // authenticated workspace is enumerated, on request, with bounded output.
    const copies = []
    let total = 0
    await catalog(vault, guard, (id, name) => {
      if (id !== paper) return
      total++
      if (copies.length < 12) copies.push(name)
    })
    guard()
    if (!db.prepare('SELECT 1 FROM papers WHERE id=? AND deleted=0').get(paper)) throw Error(conflict)
    return { ...entry, copies, total }
  }
  const note = entry?.note || row?.note
  if (!note) throw Error(conflict)
  const previous = await read(await target(vault, note))
  const data = snapshot(db, paper, undefined, layout)
  if (!data) throw Error(conflict)
  let managed
  try {
    managed = section(previous.text, paper)
  } catch {}
  const versions = ledger
    .prepare('SELECT stamp, prior FROM backups WHERE scope=? AND paper=? ORDER BY stamp DESC')
    .all(key, paper)
  return {
    ...entry,
    note,
    versions,
    recoverable: !!recovery.interrupted.get(paper)?.recoverable,
    current: previous.text,
    managed: managed?.body,
    proposed: render(data, note, zh).body,
    approval:
      !recovery.interrupted.has(paper) && managed && ['conflict', 'paused'].includes(entry?.state)
        ? { note, signature: hash(JSON.stringify(data)), prior: hash(previous.text) }
        : null,
  }
}
async function invoke({ op, paper, papers, ack, approval, prior, note }) {
  if (op === 'additions') return additions(paper, note)
  if (op === 'sync') return synchronize(papers, ack)
  if (op === 'review') return review(paper)
  if (op === 'recover' && isPaper(paper)) {
    const result = await recovery.restore(paper)
    report(paper, result.prior ? 'conflict' : 'synced', result.note, Date.now(), true)
    return result
  }
  if (op === 'resolve' && approval && isPaper(paper)) {
    // The reader may have left the review open while another copy arrived.
    paths = await catalog(vault, guard)
    return handle(paper, approval)
  }
  if (op === 'version' && isPaper(paper) && typeof prior === 'string') {
    guard()
    const result = ledger
      .prepare('SELECT body FROM backups WHERE scope=? AND paper=? AND prior=?')
      .get(key, paper, prior)
    if (!result || hash(result.body) !== prior) throw Error(conflict)
    return result.body
  }
  throw Error(invalid)
}
let queue = Promise.resolve()
parentPort.on('message', (message) => {
  if (message.op === 'close') {
    watcher?.close()
    clearTimeout(timer)
    queue.finally(() => {
      db.close()
      ledger.close()
      parentPort.close()
    })
    return
  }
  queue = queue
    .then(() => invoke(message))
    .then(
      (result) => parentPort.postMessage({ id: message.id, result }),
      (error) => parentPort.postMessage({ id: message.id, error: String(error.message) }),
    )
})
