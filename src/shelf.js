// Build folder counts and the visible list in one walk. Counts stay relative
// to the active search; a paper in Trash never contributes to an active folder.
export function shelf(papers, folders, folderId, filter) {
  const byId = new Map(folders.map((f) => [f.id, f]))
  const folder = byId.get(folderId)
  const trash = filter === 'trash'
  const counts = new Map()
  const visible = []
  let latest
  for (const p of papers) {
    const f = p.metadata.folder
    if (!p.deleted && f) counts.set(f, (counts.get(f) || 0) + 1)
    if (trash ? !p.deleted : p.deleted || (folder ? f !== folder.id : filter === 'loose' && f)) continue
    visible.push(p)
    if (!latest && p.metadata.page) latest = p
  }
  return { byId, folder, counts, trash, visible, latest }
}
