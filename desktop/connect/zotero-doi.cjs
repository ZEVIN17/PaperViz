'use strict'

// Preserve the saved spelling. Normalize only when comparing, searching or
// emitting a DOI resolver link. Never follow an incoming URL.
function identifier(value) {
  if (typeof value !== 'string' || !value.isWellFormed()) return ''
  let name = value.trim().replace(/^doi:\s*/i, '')
  const url = /^https?:\/\/(?:dx\.)?doi\.org\/(.+)$/i.exec(name)
  if (url) {
    if (/[?#]/.test(url[1])) return ''
    try {
      name = decodeURIComponent(url[1])
    } catch {
      return ''
    }
  }
  if (!/^10\.\d{4,9}\/[^\s\p{Cc}\\]+$/u.test(name) || /\/\.{1,2}(?:\/|$)/.test(name)) return ''
  return name
}
module.exports = { identifier }
