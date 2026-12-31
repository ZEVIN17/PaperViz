// Do not expose a partially copied library as a valid choice after a retry.
const fs = require('node:fs')
const path = require('node:path')
const { DatabaseSync } = require('node:sqlite')
const { Store } = require('./store.cjs')
const copy = require('./library-copy.cjs')
const invalid = () => new Error('Check the library folder / 请检查书库目录和文件')
function validExisting(target) {
  const entry = fs.lstatSync(target, { throwIfNoEntry: false })
  if (!entry) return false
  if (!entry.isDirectory() || fs.lstatSync(path.join(target, copy.incomplete), { throwIfNoEntry: false }))
    throw invalid()
  const file = path.join(target, 'library.sqlite')
  const dbFile = fs.lstatSync(file, { throwIfNoEntry: false })
  if (!dbFile) {
    if (fs.readdirSync(target).length > 0) throw Error('Directory not empty / 目标目录非空')
    return false
  }
  if (
    !dbFile.isFile() ||
    !fs.lstatSync(path.join(target, 'originals'), { throwIfNoEntry: false })?.isDirectory()
  )
    throw invalid()
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    if (db.prepare('PRAGMA user_version').get().user_version !== 1) throw invalid()
    const columns = {
      papers: 'id,title,author,subtitle,deleted,metadata,updated',
      settings: 'key,value',
      pages: 'paper,num,body,layout',
      records: 'paper,kind,id,value,updated',
      drafts: 'id,paper,body,created',
    }
    for (const [table, fields] of Object.entries(columns)) {
      if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(table))
        throw invalid()
      db.prepare('SELECT ' + fields + ' FROM ' + table + ' LIMIT 0').all()
    }
    if (db.prepare('PRAGMA quick_check(1)').get().quick_check !== 'ok') throw invalid()
  } finally {
    db.close()
  }
  return true
}
function prepareLibrary(source, target, restore) {
  if (validExisting(target)) {
    if (restore) throw invalid()
    return 'existing'
  }
  const temp = fs.mkdtempSync(path.join(path.dirname(target), '.paperviz-copy-'))
  const owned = copy.ownership(temp)
  let moved = false
  try {
    if (!restore && source instanceof Store) {
      copy.copyInto(source.root, temp, { expected: copy.boundSource(source) })
    } else {
      const backup = restore || source.backup()
      const other = new Store(temp)
      try {
        const report = other.restoreReport(backup)
        if (
          report.skipped ||
          (backup.format === 'paperviz/1' && report.imported !== backup.rows.papers.length)
        )
          throw invalid()
      } finally {
        other.close()
      }
    }
    // Never remove, merge with or overwrite an occupied destination.
    if (!owned() || !validExisting(temp) || validExisting(target)) throw invalid()
    fs.renameSync(temp, target)
    moved = true
    return restore ? 'restored' : 'created'
  } finally {
    if (!moved && owned()) fs.rmSync(temp, { recursive: true, force: true })
  }
}
// Validate the chosen place immediately. Only copy after all windows
// accepted the close. Detect directory replacement during the decision.
function planLibrary(source, target, { open = false, restore } = {}) {
  const existing = validExisting(target)
  if (open && !existing)
    throw Error('Choose the folder containing library.sqlite / 请选择含有 library.sqlite 的书库目录')
  if (
    restore !== undefined &&
    (!['paperviz/1', 'paperviz-web/1'].includes(restore?.format) || fs.existsSync(target))
  )
    throw Error('Invalid backup or destination / 备份或目标目录无效')
  const directory = path.dirname(target)
  const parent = fs.realpathSync(directory)
  const resolved = path.join(parent, path.basename(target))
  const root = fs.realpathSync(source.root)
  if (resolved === root || resolved.startsWith(root + path.sep)) throw invalid()
  const identity = (file) => {
    const stat = fs.lstatSync(file, { throwIfNoEntry: false, bigint: true })
    return stat && [stat.dev, stat.ino, stat.birthtimeNs].join('/')
  }
  const watch = [directory, target, path.join(target, 'library.sqlite')]
  const atSelection = watch.map(identity)
  return () => {
    if (fs.realpathSync(directory) !== parent || watch.some((file, i) => identity(file) !== atSelection[i]))
      throw invalid()
    if (validExisting(target) !== existing) throw invalid()
    if (existing) return 'existing'
    return prepareLibrary(source, target, restore)
  }
}
// An empty parent is never an instruction to switch or copy. A new
// recovery always gets an unused child, separate from both live libraries.
function recoveryTarget(parent) {
  for (let n = 1; n <= 1000; n++) {
    const target = path.join(parent, 'PaperViz Restored' + (n === 1 ? '' : ' ' + n))
    if (!fs.lstatSync(target, { throwIfNoEntry: false })) return target
  }
  throw invalid()
}

function reconnect(target, remember) {
  if (!target || !validExisting(target)) throw invalid()
  const store = new Store(target)
  try {
    remember(target)
    return store
  } catch (error) {
    store.close()
    throw error
  }
}
module.exports = { prepareLibrary, planLibrary, recoveryTarget, reconnect }
