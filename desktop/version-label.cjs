'use strict'
// Keep SemVer for Electron and comparison. Zero-patch releases use two
// components in the interface, installer names and new GitHub release tags.
function label(version, prefix = 'V') {
  return prefix + version.replace(/^(\d+\.\d+)\.0$/, '$1')
}
label.tag = (version) => (version.startsWith('0.') ? 'v' + version : label(version, 'v'))
module.exports = label
