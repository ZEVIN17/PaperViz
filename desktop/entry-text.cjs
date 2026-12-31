'use strict'
const { sliceText } = require('./slice-text.cjs')
const text = (s) => (typeof s === 'string' ? s : '')
function cleanText(html) {
  return text(html)
    .replace(/<[^>]*>/g, ' ')
    .replace(
      /&(?:nbsp|amp|lt|gt|quot|#39);/g,
      (x) =>
        ({
          '&nbsp;': ' ',
          '&amp;': '&',
          '&lt;': '<',
          '&gt;': '>',
          '&quot;': '"',
          '&#39;': "'",
        })[x],
    )
    .replace(/\s{2,}|[^\S ]/g, ' ')
    .trim()
}
function entryText(row) {
  return Array.isArray(row.messages)
    ? [text(row.draft), ...row.messages.map((m) => text(m?.content))].filter(Boolean).join(' ')
    : cleanText(row.html)
}
function snippet(body, q) {
  const at = q ? body.toLocaleLowerCase().indexOf(q.toLocaleLowerCase()) : 0
  const start = Math.max(0, at - 32)
  return (
    (start ? '…' : '') +
    sliceText(body, start, start + 150)
      .replace(/\s+/g, ' ')
      .trim() +
    (body.length > start + 150 ? '…' : '')
  )
}
// Never include an unsent draft in a cross-paper result. Only the
// presence of an unfinished conversation is needed to resume it.
function resumeKind(row) {
  const messages = Array.isArray(row.messages) ? row.messages : []
  const last = messages.at(-1)
  if (last?.partial || last?.role === 'user') return 'incomplete'
  if (text(row.draft).trim()) return messages.length ? 'draft' : 'unsent'
  return ''
}

function latestPreview(row, home) {
  const draft = text(row.draft).trim()
  if (home && draft) return snippet(draft)
  const ms = Array.isArray(row.messages) ? row.messages : []
  const question = ms.findLast((m) => m?.role === 'user')
  const last = ms.at(-1)
  if (ms.length > 2 || last?.partial || !last?.content)
    return snippet(text(question?.content) || text(last?.content))
  return snippet(text(last?.content))
}
function chatLocation(
  row,
  question = Array.isArray(row.messages) ? row.messages.findLast((m) => m?.role === 'user') : null,
) {
  const drafting = !!text(row.draft).trim()
  const sourcePage = ['selection', 'page'].includes(question?.scope) ? question.page : null
  const draftPage =
    row.scope === 'selection'
      ? row.selection?.page
      : !row.scope || row.scope === 'page'
        ? row.draftPage
        : null
  // Older drafts carry no page. Keep the previous question's location
  // descriptive only. Do not open that page as the new draft's context.
  const page = drafting && draftPage ? draftPage : sourcePage
  return {
    ...(drafting && draftPage && { draftAt: true }),
    ...(drafting && !draftPage && { priorOnly: true }),
    ...(Number.isSafeInteger(page) && page > 0 && { page }),
  }
}
module.exports = { chatLocation, text, cleanText, entryText, snippet, resumeKind, latestPreview }
