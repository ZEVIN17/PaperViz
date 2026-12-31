'use strict'
// Test-only Worker preload. Terminate at an actual filesystem boundary without
// giving the job a chance to execute any finally block.
const { workerData } = require('node:worker_threads')
const fs = require('node:fs')
const path = require('node:path')
if (
  workerData?.interruptAt &&
  workerData.vault.startsWith(fs.realpathSync.native(require('node:os').tmpdir()) + path.sep)
) {
  const inside = (file) =>
    file.startsWith(workerData.vault + path.sep + 'PaperViz' + path.sep + 'Notes' + path.sep)
  const rename = fs.renameSync,
    link = fs.linkSync,
    remove = fs.rmdirSync
  fs.renameSync = (from, to) => {
    const test = inside(from) && to.endsWith('previous.md')
    if (test && workerData.interruptAt === 'prepared') process.exit(75)
    const done = rename(from, to)
    if (test && workerData.interruptAt === 'displaced') process.exit(75)
    return done
  }
  fs.linkSync = (from, to) => {
    const done = link(from, to)
    if (inside(to) && from.endsWith('next.tmp') && workerData.interruptAt === 'linked') process.exit(75)
    return done
  }
  fs.rmdirSync = (folder, ...rest) => {
    const done = remove(folder, ...rest)
    if (
      inside(folder) &&
      path.basename(folder).startsWith('.paperviz-') &&
      workerData.interruptAt === 'published'
    )
      process.exit(75)
    return done
  }
}
