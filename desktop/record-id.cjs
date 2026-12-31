'use strict'
// SQLite can retain NUL in a TEXT key but node:sqlite can return the prefix.
// Validate before binding. Never repair an ambiguous key on a write path.
module.exports = (id) =>
  typeof id === 'string' && id.length > 0 && id.length <= 512 && !id.includes('\0') && id.isWellFormed()
// Reserved journals contain a valid record id plus their own namespace.
module.exports.composer = 'pv-composer-1/'
module.exports.evidence = 'paperviz:agent-evidence:1:'
module.exports.record = (kind, id) => {
  if (kind === 'history' && typeof id === 'string') {
    for (const prefix of [module.exports.composer, module.exports.evidence])
      if (id.startsWith(prefix)) return module.exports(id.slice(prefix.length))
  }
  return module.exports(id)
}
