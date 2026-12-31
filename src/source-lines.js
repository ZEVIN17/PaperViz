// Preserve the PDF's actual column boundaries when a returned quotation
// sits in a paragraph that covers most of a page.
export function quoteLines(page, block, phrase, lines) {
  const first = block.text.toLowerCase().indexOf(phrase.slice(0, 65).toLowerCase())
  if (first === -1) return []
  const result = []
  let cursor = 0
  for (const line of lines) {
    if (
      !line.text ||
      line.y < block.y - 0.003 ||
      line.bottom > block.bottom + 0.003 ||
      Math.abs(line.x - block.x) > 0.075
    )
      continue
    const start = block.text.indexOf(line.text, cursor)
    if (start === -1) continue
    cursor = start + line.text.length
    if (cursor <= first || start >= first + phrase.length) continue
    result.push({ page, x: line.x, y: line.y, w: line.w, h: line.bottom - line.y })
  }
  return result
}
