'use strict'

// Keep UTF-16 offsets used by selections and deep links, but never introduce
// a broken code point. Replacement characters stop an exact PDF lookup.
// For a corrupt saved string keep just the searchable prefix.
function sliceText(text, start, end) {
  let part = text.slice(start, end)
  if (
    part.charCodeAt(0) >= 0xdc00 &&
    part.charCodeAt(0) <= 0xdfff &&
    start > 0 &&
    text.charCodeAt(start - 1) >= 0xd800 &&
    text.charCodeAt(start - 1) <= 0xdbff
  )
    part = part.slice(1)
  if (part.isWellFormed()) return part
  return part.slice(0, part.search(/[\ud800-\udfff]/u))
}

module.exports = { sliceText }
