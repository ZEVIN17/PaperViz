'use strict'

// Both Markdown export and in-app citations must use the original offsets.
// Reject ambiguous or damaged selections, and keep plain page links instead.
function splitSelection(s, pages) {
  const cuts = s?.pageBreaks
  if (
    !Array.isArray(cuts) ||
    !cuts.length ||
    cuts.length !== pages.length - 1 ||
    !Array.isArray(s.sourcePages) ||
    s.sourcePages.length !== pages.length ||
    pages.some((p, i) => p !== s.sourcePages[i] || (i && p <= pages[i - 1])) ||
    typeof s.text !== 'string'
  )
    return
  const parts = []
  let from = 0
  for (const end of [...cuts, s.text.length]) {
    if (!Number.isSafeInteger(end) || end <= from || end > s.text.length) return
    const value = s.text.slice(from, end).trim()
    if (!value || !value.isWellFormed()) return
    parts.push(value)
    from = end
  }
  return parts
}

module.exports = { splitSelection }
