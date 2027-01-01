import { extract, openPdf } from './Pdf'
import { call } from './ui'

// Keep the first pages interactive. Later pages use bounded transactions.
export async function indexPages({ id, doc, cache, alive, paused, progress, error, missingOnly = false }) {
  let batch = [],
    failed = []
  async function flush() {
    const items = batch.splice(0)
    if (!items.length || !alive()) return
    try {
      await call('indexBatch', { id, items, missingOnly })
      items.forEach((p) => (cache[p.num - 1] = p))
    } catch {
      for (const item of items) {
        if (!alive()) return
        try {
          if (missingOnly) await call('indexBatch', { id, items: [item], missingOnly: true })
          else await call('index', { id, num: item.num, value: item })
          cache[item.num - 1] = item
        } catch (e) {
          failed.push(item.num)
          error(item.num, e)
        }
      }
    }
    if (alive()) progress(cache.slice())
  }
  // Let the PDF worker prepare one more page while we assemble or save the
  // current one. Keep the first two pages serial and consume in source order.
  let ahead
  for (let i = 0; i < doc.numPages && alive() && !paused(); i++) {
    const pending = ahead
    ahead = undefined
    if (cache[i]) continue
    try {
      const current = pending ?? extract(doc, i + 1)
      if (i >= 2 && i + 1 < doc.numPages && !cache[i + 1]) {
        ahead = extract(doc, i + 2)
        // Report a failure at its own turn. A pause, a closed reader or
        // an OCR replacement may mean this promise is never consumed.
        ahead.catch(() => {})
      }
      const pg = await current
      if (!alive()) return failed
      if (!cache[i]) batch.push({ ...pg, num: i + 1 })
      if (i < 2 || batch.length >= 12) await flush()
    } catch (e) {
      if (alive()) {
        failed.push(i + 1)
        error(i + 1, e)
      }
    }
  }
  await flush()
  return failed
}
export { batchParser } from './batch.js'

export async function indexBook(book, active, quick) {
  if (!active()) return []
  if (quick && (!book.duplicate || book.metadata.engine === 'oxide')) {
    const { title, author, pages } = quick
    if (!book.duplicate) {
      const patch = { metadata: { engine: 'oxide' } }
      if (!book.metadata.manual && title?.trim())
        Object.assign(patch, { title, author: author || book.author })
      await call('patch', { id: book.id, automatic: true, patch })
    }
    // A matching prior Oxide import may be incomplete after cancellation.
    // Add missing pages only. Never replace OCR or user-edited metadata.
    for (let i = 0; i < pages.length && active(); i += 128)
      await call('indexBatch', { id: book.id, items: pages.slice(i, i + 128), missingOnly: true })
    return []
  }
  const doc = await openPdf(await call('read', { id: book.id }))
  try {
    const info = (await doc.getMetadata().catch(() => null))?.info
    if (!book.metadata.manual && info?.Title?.trim())
      await call('patch', {
        id: book.id,
        automatic: true,
        patch: { title: info.Title, author: info.Author || book.author },
      })
    const cache = Array(doc.numPages).fill(null)
    for (const p of await call('pages', { id: book.id })) cache[p.num - 1] = p
    return await indexPages({
      id: book.id,
      doc,
      cache,
      alive: active,
      paused: () => false,
      missingOnly: true,
      progress: () => {},
      error: () => {},
    })
  } finally {
    await doc.loadingTask.destroy()
  }
}
