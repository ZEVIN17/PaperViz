'use strict'
const labels = ['provider', 'model', 'effort', 'scope']
function damagedHeader(row) {
  return (
    !Array.isArray(row?.messages) ||
    (row.title != null && typeof row.title !== 'string') ||
    (row.historyStart != null &&
      (!Number.isSafeInteger(row.historyStart) ||
        row.historyStart < 0 ||
        row.historyStart > row.messages.length)) ||
    ['threadId', 'route', 'recoveredFrom'].some((k) => row[k] != null && typeof row[k] !== 'string')
  )
}
// This predicate is shared with the history worker. Valid conversations
// never need a copy of every message or an additional database query.
function damagedChat(row) {
  return (
    damagedHeader(row) ||
    row.messages.some(
      (m) =>
        (m?.role !== 'user' && m?.role !== 'assistant') ||
        typeof m.content !== 'string' ||
        labels.some((field) => m[field] != null && typeof m[field] !== 'string') ||
        (m.page != null && (!Number.isSafeInteger(m.page) || m.page < 1)) ||
        (m.partial != null && typeof m.partial !== 'boolean'),
    )
  )
}
// Prepare a view of the stored conversations. Damaged rows are never overwritten.
// A readable fragment starts with a fresh id, with no inherited provider thread or history.
function recoverChats(rows, makeId = () => crypto.randomUUID()) {
  if (!Array.isArray(rows)) return { entries: [], warnings: rows == null ? 0 : 1 }
  const clean = [],
    recovered = [],
    seen = new Set()
  let warnings = 0
  for (const row of rows) {
    if (!Array.isArray(row?.messages)) {
      warnings++
      continue
    }
    const validId = typeof row.id === 'string' && !!row.id.trim() && !seen.has(row.id)
    if (validId) seen.add(row.id)
    if (validId && !damagedChat(row)) {
      clean.push(row)
      continue
    }
    const title = typeof row.title === 'string' ? row.title : ''
    const messages = []
    for (const message of row.messages) {
      if (!['user', 'assistant'].includes(message?.role) || typeof message.content !== 'string') {
        continue
      }
      const safe = { ...message }
      for (const field of labels) {
        if (safe[field] != null && typeof safe[field] !== 'string') {
          delete safe[field]
        }
      }
      if (safe.page != null && (!Number.isSafeInteger(safe.page) || safe.page < 1)) {
        delete safe.page
      }
      if (safe.partial != null && typeof safe.partial !== 'boolean') {
        safe.partial = true
      }
      messages.push(safe)
    }
    warnings++
    if (messages.length)
      recovered.push({
        id: makeId(),
        messages,
        title: title || messages[0].content.slice(0, 36),
        recoveredFrom: validId ? row.id : undefined,
        recovered: true,
        owner: row.owner,
        // Fragment recovery cannot revive a trashed or archived session.
        deletedAt: row.deletedAt || null,
        archived: !!row.archived,
      })
  }
  const copies = new Set(clean.map((row) => row.recoveredFrom).filter(Boolean))
  return { entries: [...clean, ...recovered.filter((row) => !copies.has(row.recoveredFrom))], warnings }
}

module.exports = { recoverChats, damagedChat }
