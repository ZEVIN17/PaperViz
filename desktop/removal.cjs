'use strict'
// Keep a recovery name on the same volume until SQLite and every unlink in
// the batch succeed. Only files created by this operation are candidates.
const fs = require('node:fs'),
  path = require('node:path')
const { randomUUID, createHash } = require('node:crypto')
const name = /^([a-f0-9]{64})\.([a-f0-9-]{36})\.pdf$/
const info = (f) => fs.lstatSync(f, { throwIfNoEntry: false })
const validFile = (f) => info(f)?.isFile()
function staging(store, create) {
  if (!info(store.dir)?.isDirectory()) throw Error('Invalid library directory')
  const dir = path.join(store.dir, '.pending-purge')
  if (!info(dir)) {
    if (!create) return null
    fs.mkdirSync(dir, { mode: 0o700 })
  }
  if (!info(dir)?.isDirectory()) throw Error('Unexpected location for pending removals')
  return dir
}
function secondName(from, to) {
  try {
    fs.linkSync(from, to)
  } catch (e) {
    if (!['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'EXDEV', 'ENOSYS'].includes(e.code)) throw e
    fs.copyFileSync(from, to, fs.constants.COPYFILE_FICLONE | fs.constants.COPYFILE_EXCL)
    const fd = fs.openSync(to, 'r')
    try {
      fs.fsyncSync(fd)
    } finally {
      fs.closeSync(fd)
    }
  }
}
function recover(store) {
  const dir = staging(store, false)
  let remaining = 0
  if (!dir) return 0
  for (const filename of fs.readdirSync(dir)) {
    const id = filename.match(name)?.[1]
    if (!id) continue
    const stage = path.join(dir, filename)
    try {
      if (!validFile(stage) || createHash('sha256').update(fs.readFileSync(stage)).digest('hex') !== id)
        throw Error('Unrecognized recovery file')
      const source = store.file(id)
      if (store.item(id)) {
        if (!info(source)) secondName(stage, source)
        else if (!validFile(source)) throw Error('Invalid PDF file')
        else store.read(id)
      }
      fs.unlinkSync(stage)
    } catch {
      remaining++
    }
  }
  return remaining
}
function purge(store, ids, choice) {
  if (!ids.length) throw Error('Select a paper first')
  const unique = new Set(ids)
  const dir = staging(store, true)
  const staged = []
  let kept
  try {
    store.tx(() => {
      kept = require('./purge-links.cjs').apply(store, unique, choice)
      for (const id of unique) {
        if (!store.item(id)?.deleted) throw Error('Move to Trash first / 需先放入回收站')
        const file = store.file(id)
        if (!info(file)) continue
        if (!validFile(file)) throw Error('Unexpected original file / 原件类型异常')
        store.read(id)
        const stage = path.join(dir, id + '.' + randomUUID() + '.pdf')
        secondName(file, stage)
        staged.push({ stage, file })
      }
      for (const k of ['selection', 'pin']) if (unique.has(store.get(k)?.paper)) store.set(k, null)
      const remove = store.db.prepare('DELETE FROM papers WHERE id=?')
      for (const id of unique) remove.run(id)
      for (const { file } of staged) fs.rmSync(file)
    })
  } catch (e) {
    store.pendingRemovals = recover(store)
    throw e
  }
  let deferred = 0
  for (const { stage } of staged)
    try {
      fs.unlinkSync(stage)
    } catch {
      deferred++
    }
  store.pendingRemovals = (store.pendingRemovals || 0) + deferred
  return { deleted: unique.size, deferred, ...kept }
}
module.exports = { purge, recover }
