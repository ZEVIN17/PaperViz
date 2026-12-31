// This one-shot handoff is scoped to an individual navigation, never a hash.
// Only bytes from a completed import can use it. A retry, password prompt or
// a visit through history always goes back through the library's file check.
const originals = new WeakMap()
export function handoff(ticket, bytes) {
  if (bytes instanceof Uint8Array && bytes.byteLength) originals.set(ticket, bytes)
}

export async function readDocument(ticket, password, request, parse, active) {
  const { id } = ticket
  let doc,
    cancelled = false
  async function start() {
    const bytes = originals.get(ticket) ?? (await request('read', { id }))
    originals.delete(ticket)
    if (cancelled || !active()) return
    const loading = await parse(bytes, password)
    if (cancelled || !active()) await loading.loadingTask.destroy()
    else doc = loading
  }
  async function discard() {
    cancelled = true
    if (doc) await doc.loadingTask.destroy().catch(() => {})
  }
  try {
    // Reading structured records does not have to delay PDF.js parsing.
    const [, records, pages] = await Promise.all([
      start(),
      request('records', { id, reader: true }),
      request('pages', { id }),
    ])
    if (!active()) {
      await discard()
      return
    }
    return { doc, records, pages }
  } catch (error) {
    await discard()
    throw error
  }
}

// Web imports and older backups can retain a page that no longer exists.
// Resolve links only against the actual document. A broken link must never
// silently become a citation for the last page of an unrelated discussion.
export function readerView(meta, jump, count = Number.MAX_SAFE_INTEGER) {
  const number = (n) => (typeof n === 'string' && /^\d+$/.test(n) ? Number(n) : n)
  const valid = (n) => Number.isSafeInteger(n) && n > 0 && n <= count
  const bound = (n, min, max, fallback) => (Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback)
  const target = number(jump?.page)
  const saved = number(meta.page)
  const explicit = valid(target)
  const resume = valid(saved)
  const offset = (y) => bound(y, 0, 1, 0)
  const stack = Array.isArray(meta.history) ? meta.history.slice(-40) : []
  const history = stack.flatMap((item) => {
    const page = number(item?.page)
    return valid(page) ? [{ page, offset: offset(item.offset) }] : []
  })
  return {
    page: explicit ? target : resume ? saved : 1,
    offset: !explicit && resume ? offset(meta.offset) : 0,
    unavailable: jump?.page != null ? !explicit : meta.page != null && !resume,
    panel: jump?.notebook
      ? 'note'
      : ['note', 'translate', 'chat', 'vision'].includes(meta.panel)
        ? meta.panel
        : '',
    zoom: bound(meta.zoom, 0.45, 3, 1),
    split: bound(meta.split, 0.32, 0.68, 0.49),
    history,
  }
}

export function cachedPages(count, entries) {
  const pages = Array(count).fill(null)
  for (const page of entries) {
    if (Number.isInteger(page?.num) && page.num >= 1 && page.num <= count) pages[page.num - 1] = page
  }
  return pages
}
