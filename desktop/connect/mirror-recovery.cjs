'use strict'

// The journal is deliberately outside both the vault and the portable library.
// Recovery may unlink *our staging links* after checking the directory identity,
// inode and bytes. Recreating a missing destination always needs an explicit
// user action, even if the interruption happened during a verified write.
const fs = require('node:fs')
const path = require('node:path')
const { hash, target, conflict } = require('./vault.cjs')
const { identity } = require('./mirror-files.cjs')
function fileData(file) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false })
  if (!stat) return null
  if (!stat.isFile() || stat.size > 20 * 1024 * 1024) throw Error(conflict)
  return { id: identity(file), hash: hash(fs.readFileSync(file)), links: stat.nlink }
}
function createRecovery({ vault, key, ledger, remember, guard }) {
  ledger.exec(`PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS writing(scope TEXT,paper TEXT,entry TEXT,PRIMARY KEY(scope,paper))`)
  const save = ledger.prepare('INSERT OR REPLACE INTO writing VALUES(?,?,?)')
  const clear = ledger.prepare('DELETE FROM writing WHERE scope=? AND paper=?')
  const interrupted = new Map()
  function prepare(stage, args, prior, next) {
    guard()
    save.run(
      key,
      args[1],
      JSON.stringify({
        stage: path.basename(stage),
        identity: identity(stage),
        args,
        prior: prior.mode === null ? null : hash(prior.text),
        next: hash(next),
      }),
    )
  }
  function commit(args) {
    ledger.exec('BEGIN IMMEDIATE')
    try {
      remember.run(...args)
      clear.run(key, args[1])
      ledger.exec('COMMIT')
    } catch (e) {
      ledger.exec('ROLLBACK')
      throw e
    }
    interrupted.delete(args[1])
  }
  async function inspect(paper, item, restore = false) {
    const [scope, id, note] = item.args
    if (
      scope !== key ||
      paper !== id ||
      !/^\.paperviz-[a-zA-Z0-9_-]{6}$/.test(item.stage) ||
      !note.startsWith('PaperViz/') ||
      !/\.md$/i.test(note)
    )
      throw Error(conflict)
    // target() rejects multi-linked files. At the interruption immediately
    // after publication we expect two links, so validate the parent first.
    const parent = path.posix.dirname(note)
    const dir = path.dirname(await target(vault, parent + '/check.tmp'))
    const file = path.join(dir, path.posix.basename(note))
    const stage = path.join(dir, item.stage)
    guard()
    const exists = fs.lstatSync(stage, { throwIfNoEntry: false })
    if (exists && (!exists.isDirectory() || identity(stage) !== item.identity)) throw Error(conflict)
    const previous = path.join(stage, 'previous.md')
    const next = path.join(stage, 'next.tmp')
    let old = fileData(previous),
      pending = fileData(next)
    let current = fileData(file)
    if ((old && old.hash !== item.prior) || (pending && pending.hash !== item.next)) throw Error(conflict)
    const recoveryFile = old ? previous : item.prior === null && pending ? next : null
    if (restore) {
      if (!recoveryFile || (old || pending).links !== 1 || current) throw Error(conflict)
      guard()
      fs.linkSync(recoveryFile, file)
      current = fileData(file)
      old = fileData(previous)
      pending = fileData(next)
    }
    if (!current) {
      return { note, state: 'missing', recoverable: !!recoveryFile && (old || pending).links === 1 }
    }
    const completed = current.hash === item.next
    if (!completed && current.hash !== item.prior) throw Error(conflict)
    // Only our own second link to this exact file is admissible.
    for (const staged of [old, pending]) {
      if (staged && staged.links !== (staged.id === current.id ? 2 : 1)) throw Error(conflict)
    }
    if (current.links !== 1 && !(current.links === 2 && [old, pending].some((s) => s?.id === current.id)))
      throw Error(conflict)
    guard()
    if (old) fs.unlinkSync(previous)
    if (pending) fs.unlinkSync(next)
    if (exists) {
      try {
        fs.rmdirSync(stage)
      } catch {}
    }
    if (completed) commit(item.args)
    else if (restore) {
      // Hold the restored file until the reader compares it to local changes.
      const args = item.args.slice()
      args[4] = 'restored'
      commit(args)
    } else clear.run(key, paper)
    interrupted.delete(paper)
    return null
  }
  async function reconcile() {
    interrupted.clear()
    for (const { paper, entry } of ledger
      .prepare('SELECT paper,entry FROM writing WHERE scope=?')
      .all(key)) {
      const item = JSON.parse(entry)
      try {
        const result = await inspect(paper, item)
        if (result) interrupted.set(paper, result)
      } catch {
        interrupted.set(paper, { note: item.args[2], state: 'conflict', recoverable: false })
      }
    }
  }
  async function restore(paper) {
    const row = ledger.prepare('SELECT entry FROM writing WHERE scope=? AND paper=?').get(key, paper)
    if (!row || !interrupted.get(paper)?.recoverable) throw Error(conflict)
    const item = JSON.parse(row.entry)
    await inspect(paper, item, true)
    return { restored: true, note: item.args[2], prior: item.prior !== null }
  }
  return { prepare, commit, reconcile, restore, interrupted }
}
module.exports = { createRecovery }
