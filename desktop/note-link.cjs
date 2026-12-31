'use strict'
// A locator is not a permission. It only identifies one note within one
// already-local paper. The protocol has no read-back or write operation.
const { createHash } = require('node:crypto')
const validKey = require('./record-id.cjs')
const identifier = (value) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
const reference = (paper, id) =>
  createHash('sha256')
    .update('paperviz/note/1/' + paper + '/' + id)
    .digest('hex')

function link(paper, id) {
  if (!identifier(paper) || !validKey(id)) return
  return 'paperviz://open/' + paper + '?note=' + reference(paper, id)
}

// A malformed or mixed note target must never fall back to page one,
// which might leave an unrelated recent note in the active editor.
function parse(u) {
  const paper = u.pathname.slice(1)
  const token = u.searchParams.get('note')
  if (
    u.protocol !== 'paperviz:' ||
    u.host !== 'open' ||
    u.username ||
    u.password ||
    u.hash ||
    u.searchParams.size !== 1 ||
    !identifier(paper) ||
    !identifier(token)
  )
    return
  return { type: 'open-note', paper, token }
}

// Scan only the index of note keys in the existing search worker. The
// editor fetches a fresh row by the full composite key after resolving.
function find(db, { paper, token }) {
  if (!identifier(paper) || !identifier(token)) return null
  const keys = db.prepare("SELECT id FROM records WHERE paper=? AND kind='note' AND instr(id,char(0))=0")
  for (const { id } of keys.iterate(paper)) {
    if (validKey(id) && reference(paper, id) === token) return id
  }
  return null
}
module.exports = { link, parse, find }
