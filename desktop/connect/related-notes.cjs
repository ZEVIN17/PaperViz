'use strict'
const noteLink = require('../note-link.cjs')

// Restricted to the full workspace grant. A previous note-only grant may
// cover neither the other paper's title nor a note on a different paper.
function relatedNotes(db) {
  const result = new Map()
  function add(id, paper, title, note) {
    if (!result.has(id)) result.set(id, [])
    result.get(id).push({ paper, title, note })
  }
  for (const row of db
    .prepare(
      `
    SELECT DISTINCT r.paper AS owner,r.id AS note,a.title AS source,b.id AS other,b.title AS target
    FROM records r
    JOIN papers a ON a.id=r.paper AND a.deleted=0
    JOIN json_each(CASE WHEN json_valid(r.value) THEN r.value ELSE '{}' END,'$.linkedPapers') j
    JOIN papers b ON b.id=j.value AND b.deleted=0 AND b.id<>r.paper
    WHERE r.kind='note'
    AND (CASE WHEN json_valid(r.value) THEN json_type(r.value,'$.linkedPapers') IS NOT NULL ELSE 1 END)
    AND CASE WHEN json_valid(r.value) THEN json_type(r.value,'$.linkedPapers')='array'
      AND NOT coalesce(json_extract(r.value,'$.deletedAt'),0)
      AND NOT coalesce(json_extract(r.value,'$.archived'),0)
      AND json_type(r.value,'$.html')='text' ELSE 0 END
    ORDER BY owner,note,other`,
    )
    .iterate()) {
    const url = noteLink.link(row.owner, row.note)
    if (!url || !/^[a-f0-9]{64}$/.test(row.other)) continue
    add(row.owner, row.other, row.target, url)
    add(row.other, row.owner, row.source, url)
  }
  return result
}
module.exports = { relatedNotes }
