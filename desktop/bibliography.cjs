'use strict'
// FTS supplies known paper ids. Do the multilingual title check before
// decoding reading history, anchors, citations and other JSON metadata.
// No second catalogue to update across imports, restores or other writers.
const { matchingNotes } = require('./desk-notes.cjs')
const item = (r) => ({ ...r, metadata: JSON.parse(r.metadata) })
function bibliography(db) {
  const all = db.prepare('SELECT * FROM papers ORDER BY updated DESC')
  const includes = (label, term) => label.toLocaleLowerCase().includes(term)
  db.function('pv_title_contains', { deterministic: true, directOnly: true }, (label, term) =>
    Number(includes(label, term)),
  )
  const sparse = db.prepare(`SELECT * FROM papers WHERE id IN (SELECT value FROM json_each(?))
    OR pv_title_contains(coalesce(title,'')||' '||coalesce(author,'')||' '||coalesce(subtitle,''),?)
    ORDER BY updated DESC,rowid`)
  const count = db.prepare('SELECT count(*) AS n FROM papers')
  const texts = db.prepare(`SELECT DISTINCT paper FROM pages WHERE instr(lower(body), lower(?))>0
    UNION ${matchingNotes(db)}`)
  return (q, matches) => {
    if (!q) return all.all().map(item)
    matches ??= texts.all(q, q).map((r) => r.paper)
    const term = q.toLocaleLowerCase()
    // Large hit lists are already available as JS data. Don't encode and
    // parse them again just to transport them across the SQLite boundary.
    if (
      (matches.length > 64 && matches.length * 4 >= count.get().n) ||
      q.includes('\0') ||
      !q.isWellFormed()
    ) {
      const ids = new Set(matches)
      return all
        .all()
        .filter((r) => ids.has(r.id) || includes([r.title, r.author, r.subtitle].join(' '), term))
        .map(item)
    }
    return sparse.all(JSON.stringify(matches), term).map(item)
  }
}
module.exports = bibliography
