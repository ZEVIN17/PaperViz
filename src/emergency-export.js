// For manual recovery when the library or a particular source is no longer
// writable. This is a personal content extract, never a runnable session.
const valid = (id) => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id)
const text = (s) => (typeof s === 'string' ? s : undefined)
const page = (num) => (Number.isSafeInteger(num) && num > 0 ? num : undefined)
function evidence(row) {
  if (!row || typeof row !== 'object') return
  return {
    paper: valid(row.paper) ? row.paper : undefined,
    page: page(row.page),
    text: text(row.text),
    source: text(row.source),
    image: /^data:image\/(?:png|jpeg|webp);base64,/.test(text(row.image)) ? row.image : undefined,
  }
}
export function recoveryContent(items) {
  const records = items.map(({ kind, row }) => {
    if (!valid(row.owner) || !['note', 'chat'].includes(kind)) throw Error('Invalid recovery record')
    const common = { kind, paper: row.owner, title: text(row.title), topic: text(row.topic) }
    if (kind === 'note') return { ...common, html: text(row.html) }
    return {
      ...common,
      draft: text(row.draft),
      selection: evidence(row.selection),
      compare: evidence(row.compare),
      messages: row.messages.map((m) => ({
        role: text(m?.role),
        content: text(m?.content),
        partial: m?.partial === true || undefined,
        page: page(m?.page),
        evidence: evidence(m?.evidence),
        compare: evidence(m?.compare),
      })),
    }
  })
  return JSON.stringify({ format: 'paperviz-unsaved-content/1', records }, null, 2)
}
