import { splitSelection } from '../desktop/selection-parts.cjs'
export { splitSelection }

// Preserve the exact text used by copy, lookup and highlights. Store only
// UTF-16 offsets for page breaks so a multi-page quote isn't saved twice.
export function selectedText(spans) {
  const chunks = []
  for (const { page, text } of spans) {
    if (chunks.at(-1)?.page !== page) chunks.push({ page, parts: [] })
    chunks.at(-1).parts.push(text)
  }
  let text = ''
  const sourcePages = [],
    pageBreaks = []
  for (const chunk of chunks) {
    let part = chunk.parts.join('')
    if (!text) part = part.trimStart()
    if (part.trim()) {
      if (sourcePages.length) pageBreaks.push(text.length)
      sourcePages.push(chunk.page)
    }
    text += part
  }
  return { text: text.trimEnd(), ...(sourcePages.length > 1 && { sourcePages, pageBreaks }) }
}

export function selectionPages(s, total) {
  if (s?.noSource) return []
  // A stored selection predating pageBreaks may carry just the first page
  // in sourcePages but still have selection rectangles for additional pages.
  const pages = Array.isArray(s?.sourcePages) ? s.sourcePages : [s?.page]
  const rects = Array.isArray(s?.rects) && !s.image ? s.rects.map((r) => r?.page) : []
  return [...new Set([...pages, ...rects].filter((p) => Number.isSafeInteger(p) && p > 0 && p <= total))]
}

export function multiPageText(selection, pages, lang) {
  const parts = splitSelection(selection, pages)
  if (parts) return parts.map((part, i) => '[p. ' + pages[i] + '] ' + part).join('\n')
  // Figure evidence has separate page labels already. Don't discard them.
  if (selection.image || !selection.rects?.length) return selection.text
  const note = lang === 'en' ? 'page boundaries unavailable' : '缺少分页位置'
  return '[pp. ' + pages.join(', ') + ' · ' + note + '] ' + selection.text
}
