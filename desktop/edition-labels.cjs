'use strict'
// Labels describe the editions present in a particular view. Paper identity
// and links always use the full id. Repeated pages of one PDF are one edition.
function editionLabels(rows) {
  const known = new Map()
  const subtitle = (row) => String(row.subtitle || '').trim()
  const identity = (row) => row.paper || row.id
  const key = (row) => subtitle(row) + '\0' + row.title
  for (const row of rows) {
    const k = key(row)
    if (!known.has(k)) known.set(k, identity(row))
    else if (known.get(k) !== identity(row)) known.set(k, null)
  }
  function edition(row) {
    const sub = subtitle(row)
    if (known.get(key(row)) !== null) return sub
    return ['PDF ' + identity(row).slice(0, 8), sub].filter(Boolean).join(' · ')
  }
  function heading(row) {
    const label = edition(row)
    return label ? label + ' · ' + row.title : row.title
  }
  return { edition, heading }
}
module.exports = { editionLabels }
