'use strict'
// Build a new, self-contained library from one SQLite snapshot. Do not copy
// the live database, WAL, FTS index, cached credentials or connection state.
const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { pathToFileURL } = require('node:url')
const { Store, fileIdentity, incomplete } = require('./store.cjs')
const composer = require('./composer.cjs')
const changed = '书库或目录已变动，请重新选择 · Library or destination changed'
const corrupt = '书库校验失败，未生成副本 · Library verification failed'
const requireTrue = (value, message = corrupt) => {
  if (!value) throw Error(message)
}
const dbPath = (root) => path.join(root, 'library.sqlite')
function identity(file, dir = false) {
  const stat = fs.lstatSync(file, { bigint: true })
  requireTrue(dir ? stat.isDirectory() : stat.isFile(), changed)
  return [stat.dev, stat.ino, stat.birthtimeNs].join('/')
}
function version(stat) {
  requireTrue(stat?.isFile(), changed)
  return [stat.dev, stat.ino, stat.birthtimeNs, stat.size, stat.mtimeNs, stat.ctimeNs].join('/')
}
function fileVersion(file) {
  return version(fs.lstatSync(file, { bigint: true, throwIfNoEntry: false }))
}
// Never remove a different directory occupying the same temporary path.
function ownership(dir) {
  const parent = path.dirname(dir)
  const a = identity(parent, true),
    b = identity(dir, true)
  return () => {
    try {
      return identity(parent, true) === a && identity(dir, true) === b
    } catch {
      return false
    }
  }
}
function fingerprint(root) {
  return [identity(root, true), identity(dbPath(root)), identity(path.join(root, 'originals'), true)].join(
    ':',
  )
}

function boundSource(store) {
  const expected = fingerprint(store.root)
  requireTrue(store.databaseIdentity === fileIdentity(dbPath(store.root)), changed)
  return expected
}

function copyRows(root, target) {
  const dest = new Store(target, { creatingCopy: true })
  const db = dest.db
  try {
    const source = pathToFileURL(dbPath(root))
    source.searchParams.set('mode', 'ro')
    db.prepare('ATTACH DATABASE ? AS incoming').run(source.href)
    db.exec('BEGIN')
    try {
      requireTrue(db.prepare('PRAGMA incoming.user_version').get().user_version === 1)
      // A pending composer edit refers to the original rowid. Preserve it
      // before folding the journal in the destination, never in the source.
      for (const name of ['papers', 'pages', 'records', 'drafts']) {
        const columns = db
          .prepare('PRAGMA main.table_info(' + name + ')')
          .all()
          .map((c) => c.name)
        const fields = ['rowid', ...columns].join(',')
        db.exec(
          'INSERT INTO main.' + name + ' (' + fields + ') SELECT ' + fields + ' FROM incoming.' + name,
        )
      }
      db.exec(`INSERT INTO main.settings SELECT key,value FROM incoming.settings
               WHERE key IN ('prefs','folders','pin','starter')
               OR (key GLOB 'zotero-recheck-*' AND length(key)=79 AND value='true'
                 AND substr(key,16) IN (SELECT id FROM main.papers))`)
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
    db.exec('DETACH DATABASE incoming')
    composer.compact(dest)
    for (const [table, field] of [
      ['settings', 'value'],
      ['papers', 'metadata'],
      ['records', 'value'],
      ['pages', 'layout'],
    ]) {
      requireTrue(
        !db.prepare('SELECT 1 FROM ' + table + ' WHERE json_valid(' + field + ') IS NOT 1 LIMIT 1').get(),
      )
    }
    for (const invalid of [
      "SELECT 1 FROM papers WHERE typeof(title)<>'text' OR length(title)=0 OR json_type(metadata) IS NOT 'object'",
      "SELECT 1 FROM pages WHERE typeof(num)<>'integer' OR num<1 OR typeof(body)<>'text' OR json_type(layout,'$.blocks') IS NOT 'array'",
      "SELECT 1 FROM settings WHERE key='folders' AND json_type(value) IS NOT 'array'",
      "SELECT 1 FROM settings, json_each(settings.value) f WHERE settings.key='folders' AND (f.type<>'object' OR json_type(f.value,'$.id') IS NOT 'text' OR json_type(f.value,'$.name') IS NOT 'text')",
      "SELECT 1 FROM records WHERE kind NOT IN ('note','marks','chat','tr','pins','history','legacy','revision') OR kind IS NULL",
    ])
      requireTrue(!db.prepare(invalid + ' LIMIT 1').get())
    requireTrue(!db.prepare('PRAGMA foreign_key_check').get())
    requireTrue(db.prepare('PRAGMA quick_check(1)').get().quick_check === 'ok')
    const ids = db
      .prepare('SELECT id FROM papers ORDER BY id')
      .all()
      .map((r) => r.id)
    requireTrue(ids.every((id) => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id)))
    return ids
  } finally {
    db.close()
  }
}

// Clone on filesystems that support copy-on-write. Never hard-link a PDF.
// Verify the destination from disk in bounded chunks before publishing it.
function copyOriginal(root, target, id, buffer, check) {
  const name = id + '.pdf'
  const from = path.join(root, 'originals', name),
    to = path.join(target, 'originals', name)
  const before = identity(from)
  fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL | fs.constants.COPYFILE_FICLONE)
  requireTrue(identity(from) === before && identity(to) !== before, changed)
  fs.chmodSync(to, 0o600)
  const file = fs.openSync(to, 'r+')
  try {
    const stamp = version(fs.fstatSync(file, { bigint: true }))
    const digest = createHash('sha256')
    let length = 0
    for (;;) {
      check()
      const count = fs.readSync(file, buffer)
      if (!count) break
      if (!length) requireTrue(buffer.subarray(0, Math.min(1024, count)).includes('%PDF-'))
      digest.update(buffer.subarray(0, count))
      length += count
    }
    requireTrue(digest.digest('hex') === id, '原件缺失或指纹不符，请先重新关联 · Missing or changed PDF')
    fs.fsyncSync(file)
    requireTrue(fileVersion(to) === stamp, changed)
    return { length, to, stamp }
  } finally {
    fs.closeSync(file)
  }
}

function copyInto(
  root,
  target,
  { expected = fingerprint(root), check = () => {}, progress = () => {} } = {},
) {
  requireTrue(fingerprint(root) === expected, changed)
  check()
  requireTrue(!fs.readdirSync(target).length, changed)
  const flag = path.join(target, incomplete)
  fs.writeFileSync(flag, '', { flag: 'wx', mode: 0o600, flush: true })
  const owns = ownership(target)
  const marker = fileVersion(flag)
  const ids = copyRows(root, target)
  const dir = path.join(target, 'originals')
  const originals = identity(dir, true)
  const files = [{ to: dbPath(target), stamp: fileVersion(dbPath(target)) }]
  function intact() {
    requireTrue(
      owns() &&
        identity(dir, true) === originals &&
        fileVersion(flag) === marker &&
        fingerprint(root) === expected,
      changed,
    )
  }
  const buffer = Buffer.allocUnsafe(1024 * 1024)
  let bytes = 0,
    done = 0
  progress({ total: ids.length, done, bytes })
  for (const id of ids) {
    check()
    intact()
    const entry = copyOriginal(root, target, id, buffer, check)
    files.push(entry)
    bytes += entry.length
    progress({ total: ids.length, done: ++done, bytes })
  }
  // A file verified early in the transfer might since have moved, been
  // replaced or edited by a sync client. Check its metadata before commit.
  intact()
  for (const { to, stamp } of files) {
    check()
    requireTrue(fileVersion(to) === stamp, changed)
  }
  intact()
  fs.unlinkSync(flag)
  return { done, bytes, total: ids.length }
}

function destination(root, folder) {
  const parent = fs.realpathSync(folder)
  const source = fs.realpathSync(root)
  const relative = path.relative(source, parent)
  requireTrue(
    relative && (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)),
    '请另选书库外的位置 · Choose a folder outside the library',
  )
  return { parent, folderId: identity(parent, true) }
}

function snapshot(root, { parent, folderId, expected }, options = {}) {
  requireTrue(identity(parent, true) === folderId, changed)
  const tmp = fs.mkdtempSync(path.join(parent, '.pv-copy-'))
  const owned = ownership(tmp)
  const now = new Date()
  const localDay = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
  const target = path.join(parent, 'PaperViz Backup ' + localDay + ' ' + tmp.slice(-6))
  let published = false
  try {
    const report = copyInto(root, tmp, { ...options, expected })
    requireTrue(
      owned() && identity(parent, true) === folderId && !fs.lstatSync(target, { throwIfNoEntry: false }),
      changed,
    )
    options.check?.()
    fs.renameSync(tmp, target)
    published = true
    return { ...report, target }
  } finally {
    if (!published && owned()) fs.rmSync(tmp, { recursive: true, force: true })
  }
}
module.exports = { ownership, fingerprint, boundSource, destination, copyInto, snapshot, incomplete }
