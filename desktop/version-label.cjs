'use strict'

// Match the public artifact names while retaining full versions in package metadata.
module.exports = function versionLabel(version, prefix = '') {
  if (version === '0.0.0' || version === '0.5.0' || version === '0.6.0') return 'V' + version.slice(0, -2)
  return prefix + version
}
