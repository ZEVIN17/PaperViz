'use strict'
const { createHash, randomUUID } = require('node:crypto')
const missing = '没有已分享的选区 · No shared selection.'
const invalid =
  '请在已索引的同一页选择原文，原授权未变 · Select original text from a single indexed page. Existing access is unchanged.'
const normalize = (s) => s.normalize('NFC').replace(/\s+/gu, ' ').trim()
const digest = (s) => createHash('sha256').update(s).digest('hex')
const isPage = (n) => Number.isSafeInteger(n) && n > 0
function source(db, paper, page) {
  if (typeof paper !== 'string' || !isPage(page)) return
  const row = db
    .prepare(
      'SELECT p.body,a.title FROM pages p JOIN papers a ON a.id=p.paper WHERE p.paper=? AND p.num=? AND a.deleted=0',
    )
    .get(paper, page)
  if (row?.body) return { title: row.title, body: normalize(row.body) }
}

// Grants are instance-local. Legacy selections belonged to an earlier
// process, so a newly opened library always begins without a shared passage.
function sharing(db) {
  let current
  const clearLegacy = () => db.prepare("DELETE FROM settings WHERE key='selection'").run()
  clearLegacy()
  function grant({ paper, page, text, rects }) {
    const original = source(db, paper, page)
    if (
      !original ||
      typeof text !== 'string' ||
      !text.trim() ||
      text.length > 65536 ||
      text.includes('\0') ||
      !text.isWellFormed() ||
      (rects != null && (!Array.isArray(rects) || rects.some((r) => r?.page !== page)))
    )
      throw Error(invalid)
    const quote = normalize(text)
    if (!original.body.includes(quote)) throw Error(invalid)
    current = { paper, page, text, quote, id: randomUUID(), hash: digest(original.body), context: false }
  }
  function clear(paper) {
    if (!paper || (Array.isArray(paper) ? paper.includes(current?.paper) : current?.paper === paper))
      current = undefined
    clearLegacy()
  }
  function read() {
    // A v1 host may still place its just-selected text here. Consume it once
    // and deliberately ignore any unverified context or private properties.
    const row = db.prepare("SELECT value FROM settings WHERE key='selection'").get()
    if (row) {
      clear()
      try {
        grant(JSON.parse(row.value))
      } catch {
        return
      }
    }
    if (!current) return
    const original = source(db, current.paper, current.page)
    if (!original || digest(original.body) !== current.hash) {
      current = undefined
      return
    }
    const { body, title } = original,
      { quote } = current
    const start = body.indexOf(quote),
      end = start + quote.length
    const unique = start === body.lastIndexOf(quote)
    const before = unique ? body.slice(Math.max(0, start - 150), start).replace(/^[\uDC00-\uDFFF]/, '') : ''
    const after = unique ? body.slice(end, end + 150).replace(/[\uD800-\uDBFF]$/, '') : ''
    const clipped = {
      before: unique && start > before.length,
      after: unique && body.length - end > after.length,
    }
    return { ...current, title, before, after, clipped, canContext: Boolean(before || after) }
  }
  function describe() {
    const item = read()
    if (!item) return null
    const { id, paper, page, text, before, after, context, canContext, title } = item
    return { id, paper, page, text, before, after, context, canContext, title, clipped: item.clipped }
  }
  function set(data) {
    grant(data)
    clearLegacy()
    return describe()
  }
  function context({ id, enabled }) {
    const item = read()
    if (!item || item.id !== id || typeof enabled !== 'boolean' || (enabled && !item.canContext))
      throw Error(missing)
    current.context = enabled
    return describe()
  }
  function selection() {
    const item = read()
    if (!item) throw Error(missing)
    const { paper, page, text, context, before, after } = item
    return { paper, page, text, before: context ? before : '', after: context ? after : '' }
  }
  return { set, context, clear, describe, selection, read }
}
module.exports = { sharing, source, normalize, digest, isPage }
