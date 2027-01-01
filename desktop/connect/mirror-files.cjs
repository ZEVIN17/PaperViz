'use strict'

const fs = require('node:fs')
const fsp = require('node:fs/promises')
const { setImmediate: yieldTurn } = require('node:timers/promises')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { vaultRoot, target, hash, invalid, conflict } = require('./vault.cjs')

const workspace = 'PaperViz'
const blocked = () => Error('位置已变，请重新授权 · Location changed. Authorize again.')
const identity = (file) => {
  const s = fs.lstatSync(file, { bigint: true })
  if (s.isSymbolicLink()) throw Error(invalid)
  return [s.dev, s.ino, s.birthtimeNs].map(String).join('.')
}
function scope(library, vault) {
  return hash(
    JSON.stringify([
      library,
      identity(library),
      vault,
      identity(vault),
      identity(path.join(vault, workspace)),
    ]),
  )
}
async function initialize(library, vault, zh, check, layout) {
  await vaultRoot(vault)
  const root = path.resolve(vault, workspace)
  if (
    [root, path.dirname(library)].some((p, i) => {
      const rel = path.relative(p, i ? root : path.dirname(library))
      return !rel || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep))
    })
  )
    throw Error('请选择书库之外的笔记目录 · Choose a notes folder outside the library.')
  const folders = ['Notes', 'Attachments', 'Templates']
  if (layout) folders.push('Papers', 'Images', 'Topics')
  let key
  for (const part of folders) {
    check()
    const probe = await target(vault, workspace + '/' + part + '/probe-' + randomUUID() + '.tmp', true)
    check()
    key ||= scope(library, vault)
    if (scope(library, vault) !== key) throw blocked()
    const linked = probe + '.link'
    const payload = randomUUID()
    let created = false,
      mirrored = false
    try {
      fs.writeFileSync(probe, payload, { flag: 'wx', mode: 0o600, flush: true })
      created = true
      fs.linkSync(probe, linked)
      mirrored = true
      if (fs.readFileSync(linked, 'utf8') !== payload) throw Error(invalid)
    } finally {
      if (mirrored) fs.unlinkSync(linked)
      if (created) fs.unlinkSync(probe)
    }
  }
  for (const [name, text] of Object.entries(require('./workspace-templates.cjs').templates(zh))) {
    if (!layout && name !== 'Templates/Reading.md') continue
    const file = await target(vault, workspace + '/' + name)
    check()
    if (scope(library, vault) !== key) throw blocked()
    if (fs.existsSync(file)) continue
    publish(file, { mode: null }, text, check)
    const verified = await target(vault, workspace + '/' + name)
    if ((await fsp.readFile(verified, 'utf8')) !== text) throw Error(conflict)
  }
  check()
  if (scope(library, vault) !== key) throw blocked()
  return { key, zh: Boolean(zh), ...(layout && { layout }) }
}

// A moved note can have long YAML properties before its managed section.
// Look for ASCII identifiers only, keeping one window and enough preceding
// bytes to disambiguate a split marker from the middle of an ordinary line.
async function managedIds(handle, guard) {
  const stat = fs.fstatSync(handle)
  if (!stat.isFile() || stat.nlink !== 1) throw Error(invalid)
  const end = Math.min(stat.size, 20 * 1024 * 1024)
  const ids = new Set()
  let offset = 0,
    carry = '',
    windows = 0
  let buffer = Buffer.allocUnsafe(Math.min(end, 8192))
  while (offset < end) {
    if (offset) {
      if (++windows % 16 === 0) await yieldTurn()
      if (offset === 8192) buffer = Buffer.allocUnsafe(Math.min(end - offset, 65536))
    }
    const size = Math.min(buffer.length, end - offset)
    guard()
    const bytesRead = fs.readSync(handle, buffer, 0, size, offset)
    if (!bytesRead) throw Error(conflict)
    const text = carry + buffer.toString('latin1', 0, bytesRead)
    for (const marker of text.matchAll(/^<!-- paperviz:([0-9a-f]{64}):/gm)) {
      if (marker.index || offset === carry.length) ids.add(marker[1])
    }
    if (ids.size) break
    offset += bytesRead
    carry = text.slice(-80)
  }
  return ids
}

async function catalog(vault, guard, visit) {
  const result = new Map()
  let seen = 0
  async function walk(relative, depth = 0) {
    if (depth > 20) throw Error(invalid)
    guard()
    const dir = path.dirname(await target(vault, relative + '/probe.tmp'))
    guard()
    for (const entry of await fsp.readdir(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue
      const name = relative + '/' + entry.name
      if (entry.isDirectory()) {
        if (name !== 'PaperViz/Attachments' && name !== 'PaperViz/Templates') await walk(name, depth + 1)
        continue
      }
      if (!entry.isFile() || !/\.md$/i.test(entry.name)) continue
      if (++seen > 100000) throw Error(invalid)
      // Leave room for watcher events during large scans. The main process
      // can still revoke this worker via Atomics before any individual read.
      if (seen % 16 === 0) await yieldTurn()
      guard()
      const file = await target(vault, name).catch((e) => {
        if (e.message === invalid) return null
        throw e
      })
      if (!file) continue
      // A grant can be revoked during path resolution or a blocking read.
      guard()
      const handle = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0))
      try {
        const ids = await managedIds(handle, guard)
        guard()
        for (const id of ids) {
          visit?.(id, name)
          result.set(id, result.has(id) ? null : name)
        }
      } finally {
        fs.closeSync(handle)
      }
    }
  }
  await walk(workspace)
  return result
}

async function saveAsset(vault, relative, bytes, guard) {
  const output = await target(vault, relative, true)
  guard()
  if (fs.existsSync(output)) {
    if (fs.statSync(output).size !== bytes.length || !fs.readFileSync(output).equals(bytes))
      throw Error(conflict)
    return
  }
  const stage = output + '.' + randomUUID() + '.tmp'
  fs.writeFileSync(stage, bytes, { flag: 'wx', mode: 0o600, flush: true })
  try {
    guard()
    fs.linkSync(stage, output)
  } finally {
    fs.unlinkSync(stage)
  }
}

// All synchronous I/O below runs on the mirror worker. A second writer can
// create a new path at any point. Never replace that path. Retain the old
// inode if another writer raced us, even when it no longer matches the backup.
function publish(file, previous, after, guard, prepare) {
  if (Buffer.byteLength(after) > 20 * 1024 * 1024) throw Error('Note exceeds 20 MB.')
  const stage = fs.mkdtempSync(path.join(path.dirname(file), '.paperviz-'))
  const next = path.join(stage, 'next.tmp')
  const saved = path.join(stage, 'previous.md')
  let moved = false,
    committed = false
  try {
    fs.writeFileSync(next, after, { flag: 'wx', mode: previous.mode ?? 0o600, flush: true })
    guard()
    prepare?.(stage)
    guard()
    if (previous.mode !== null) {
      fs.renameSync(file, saved)
      moved = true
      const current = fs.lstatSync(saved)
      if (
        !current.isFile() ||
        current.nlink !== 1 ||
        (current.mode & 0o777) !== previous.mode ||
        current.size !== Buffer.byteLength(previous.text) ||
        !fs.readFileSync(saved).equals(Buffer.from(previous.text))
      )
        throw Error(conflict)
    }
    guard()
    fs.linkSync(next, file)
    committed = true
    if (moved) {
      if (!fs.readFileSync(saved).equals(Buffer.from(previous.text))) throw Error(conflict)
      fs.unlinkSync(saved)
    }
  } finally {
    fs.rmSync(next, { force: true })
    if (moved && !committed) {
      try {
        fs.linkSync(saved, file)
        fs.unlinkSync(saved)
      } catch {
        // Another path won the race. Preserve the displaced file for inspection.
        throw Error(conflict)
      }
    }
    try {
      fs.rmdirSync(stage)
    } catch {}
  }
}
module.exports = { identity, scope, initialize, catalog, saveAsset, publish, blocked }
