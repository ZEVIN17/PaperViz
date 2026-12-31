// On a dense table a block can span multiple rows or the entire column.
// Measure only a unique, complete numeral inside the chosen block, after
// PDF.js has mounted the live text layer. Never change the OS selection.
export function valueMark(page, target, blocks) {
  const { value, x, y, bottom } = target
  if (!value || ![x, y, bottom].every(Number.isFinite)) return
  // A complete span in the next column is not evidence of the selected
  // value if that one was split between PDF text items. Refuse ambiguous
  // duplicates within a block and bound the search on both sides.
  if (
    !Array.isArray(blocks) ||
    blocks.length > 2048 ||
    typeof target.text !== 'string' ||
    target.text.indexOf(value) !== target.text.lastIndexOf(value)
  )
    return
  const bounds = page.getBoundingClientRect()
  if (!bounds.width || !bounds.height) return
  let result,
    count = 0,
    spans = 0
  const range = document.createRange()
  for (const el of page.querySelectorAll('.textLayer span:not(.markedContent)')) {
    if (++spans > 8192) return
    const node = el.firstChild
    if (node?.nodeType !== Node.TEXT_NODE || el.childNodes.length !== 1) continue
    const raw = node.data
    for (let i = raw.indexOf(value); i !== -1; i = raw.indexOf(value, i + value.length)) {
      const end = i + value.length
      if (/[\d.,+−-]/.test(raw[i - 1] || '') || /^([\d%‰％]|[.,]\d)/.test(raw.slice(end, end + 2))) continue
      if (++count > 32) return
      range.setStart(node, i)
      range.setEnd(node, end)
      const box = range.getBoundingClientRect()
      if (box.width <= 0 || box.height <= 0) continue
      const top = (box.top - bounds.top) / bounds.height
      const left = (box.left - bounds.left) / bounds.width
      const center = top + box.height / bounds.height / 2
      if (center < y - 0.003 || center > bottom + 0.003 || left < x - 0.01) continue
      if (
        blocks.some(
          (b) => b?.x > x && left >= b.x - 0.002 && center >= b.y - 0.003 && center <= b.bottom + 0.003,
        )
      )
        continue
      // If alignment is uncertain, leave just the page in view.
      if (result) return
      result = { x: left, y: top, w: box.width / bounds.width, h: box.height / bounds.height }
    }
  }
  return result
}
