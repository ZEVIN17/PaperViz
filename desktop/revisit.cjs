'use strict'
// Used only when a reader explicitly opens a paper's recap. No per-book
// queries on the shelf and no new index or copy of private research material.
const { text, snippet, cleanText, resumeKind, chatLocation } = require('./entry-text.cjs')
const { entries, replacements } = require('./entries.cjs')
const valid = require('./record-id.cjs')
const composer = require('./composer.cjs')

function preview(kind, row, defer = false) {
  if (!row || row.deletedAt || row.archived || !valid(row.id)) return
  const { owner, id } = row
  const at = Number.isSafeInteger(row.updatedAt) ? row.updatedAt : 0
  const title = snippet(text(row.title))
  if (kind === 'note') {
    if (typeof row.html !== 'string') return
    // A title alone qualifies a note for the recap. Delay cleaning large
    // bodies until the two newest visible notes have been selected.
    if (defer && title) return { kind, owner, id, at, title, excerpt: () => snippet(cleanText(row.html)) }
    const excerpt = snippet(cleanText(row.html))
    if (!title && !excerpt && !/<img\b/i.test(row.html)) return
    return { kind, owner, id, at, title, excerpt }
  }
  if (!Array.isArray(row.messages)) return
  const question = row.messages.findLast((m) => m?.role === 'user')
  const resume = resumeKind(row)
  if (!question && !resume) return
  // The original question is useful context. Never ship a draft, a model
  // answer, a provider thread id, a selected image or its hidden text here.
  return {
    kind,
    owner,
    id,
    at,
    title,
    excerpt: snippet(text(question?.content)),
    resume,
    ...chatLocation(row, question),
  }
}
function revisit(db, { paper, entry }) {
  if (typeof paper !== 'string' || !/^[a-f0-9]{64}$/.test(paper)) throw Error('Invalid paper')
  const live = db.prepare('SELECT metadata FROM papers WHERE id=? AND deleted=0')
  const found = live.get(paper)
  if (!found) return null
  const last = JSON.parse(found.metadata)
  const replaced = replacements(db)
  function linked(owner, id) {
    if (
      owner !== last.noteOwner ||
      id !== last.note ||
      !valid(id) ||
      typeof owner !== 'string' ||
      !/^[a-f0-9]{64}$/.test(owner) ||
      !live.get(owner)
    )
      return
    const row = entries(db, owner, 'note', id)
    if (Array.isArray(row?.linkedPapers) && row.linkedPapers.includes(paper)) return preview('note', row)
  }
  if (entry) {
    const { owner, id, kind } = entry
    if (owner !== paper) return (kind === 'note' && linked(owner, id)) || null
    if (!valid(id)) return null
    const row = entries(db, owner, kind, id)
    if (kind === 'chat' && replaced(row)) return null
    return preview(kind, row) ?? null
  }
  const note = [],
    chat = []
  const shared = last.noteOwner !== paper && linked(last.noteOwner, last.note)
  const query = db.prepare(`SELECT rowid,kind,id,value,updated FROM records
    WHERE paper=? AND kind IN ('chat','note')`)
  query.setReturnArrays(true)
  for (const [rowid, kind, id, value, updated] of query.iterate(paper)) {
    const r = { rowid, paper, kind, id, value, updated }
    const raw = composer.merge(db, r, JSON.parse(r.value))
    if (r.kind === 'note' && (raw?.archived || raw?.deletedAt || typeof raw?.html !== 'string')) continue
    const row = {
      ...raw,
      owner: paper,
      id: r.id,
      updatedAt: raw?.updatedAt || r.updated,
    }
    if (r.kind === 'chat' && replaced(row)) continue
    const item = preview(r.kind, row, true)
    if (!item) continue
    const list = r.kind === 'chat' ? chat : note
    list.push(item)
    list.sort((a, b) => Number(!!b.resume) - Number(!!a.resume) || b.at - a.at)
    if (list.length > 2) list.pop()
  }
  if (shared) note.splice(0, 0, shared)
  const visible = note.slice(0, 2)
  for (const item of visible) if (typeof item.excerpt === 'function') item.excerpt = item.excerpt()
  return { chat, note: visible }
}
module.exports = { revisit }
