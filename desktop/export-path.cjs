'use strict'
const fs = require('node:fs')
const path = require('node:path')

// Resolve only the selected directory. The destination need not exist and
// atomic rename must replace a leaf symlink, never write through it.
function exportPath(root, file) {
  const inside = () => Error('Choose a location outside the library / 请另选书库外的位置')
  if (path.resolve(file).startsWith(path.resolve(root) + path.sep)) throw inside()
  const parent = fs.realpathSync.native(path.dirname(file))
  const library = fs.statSync(root, { bigint: true })
  // Case folding, Unicode normalization and volume aliases depend on the
  // filesystem. Compare directory identities instead of guessing from names.
  for (let dir = parent; ; dir = path.dirname(dir)) {
    const entry = fs.statSync(dir, { bigint: true })
    if (entry.dev === library.dev && entry.ino === library.ino) throw inside()
    if (dir === path.dirname(dir)) break
  }
  return path.join(parent, path.basename(file))
}
module.exports = { exportPath }
