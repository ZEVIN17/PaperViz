'use strict'
const { entry, publicationField } = require('./zotero.cjs')
const { identifier } = require('./zotero-doi.cjs')
const fields = ['doi', 'publicationTitle', 'date', 'volume', 'issue', 'pages']
function read(row) {
  const data = { itemType: row.data.itemType, doi: entry(row).doi || '' }
  for (const k of fields.slice(1)) data[k] = publicationField(row.data, k) || ''
  return data
}
// Three-way per field. Editing a DOI must not discard a journal changed
// in Zotero, and an empty field is never an implicit request to erase data.
function merge(p, row, prior, issue) {
  const remote = {},
    current = read(row),
    before = prior?.localBib,
    after = p.metadata.bibliography || {}
  const local = { ...after, itemType: current.itemType }
  const kind = current.itemType
  for (const k of fields) {
    const a = String(after[k] ?? '').trim(),
      b = current[k]
    if (a === b) continue
    const push = a !== (before?.[k] || ''),
      pull = b !== (prior?.remoteBib?.[k] || '')
    if (!push && before && !pull) continue
    let choice = push ? (pull ? '' : 'push') : 'pull'
    if (k === 'doi' && a && !identifier(a)) {
      issue(p.id, 'invalidDOI', p.title, a)
      return
    }
    if (!a && !before) choice = 'pull'
    const unsupported =
      (!['conferencePaper', 'journalArticle'].includes(kind) && k !== 'date') ||
      (kind === 'conferencePaper' && ['volume', 'issue'].includes(k))
    if (unsupported && push) choice = ''
    if (!choice || (choice === 'push' && !a && b))
      choice = issue(
        p.id,
        'metadata',
        k + ' · ' + (a || '—'),
        b || '—',
        unsupported ? ['keep', 'pull'] : ['keep', 'pull', 'push'],
        [row.key, row.version, k],
      )
    if (!choice) return
    if (choice === 'pull') local[k] = b
    if (choice === 'push') {
      const field =
        k === 'doi'
          ? 'DOI'
          : k === 'publicationTitle' && kind === 'conferencePaper'
            ? 'proceedingsTitle'
            : k
      remote[field] = a
    }
  }
  return { remote, local }
}
module.exports = { read, merge }
