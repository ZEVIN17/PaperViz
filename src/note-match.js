// Locate a phrase without touching the browser selection or serialized HTML.
// A single word can be split by an inline format change. Block boundaries,
// line breaks and embedded figures act as whitespace in the search.
export function revealMatch(editor, sheet, query) {
  // Very large pasted selections can exceed the regular expression budget.
  // Opening the note is still useful even without a temporary highlight.
  if (!query.trim() || query.length > 4096 || !CSS.highlights) return
  const parts = []
  let text = ''
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  let block
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType !== Node.TEXT_NODE) {
      if (node.matches('br,img')) text += ' '
      continue
    }
    const parent = node.parentElement.closest('h1,h2,h3,p,blockquote,div,pre,li')
    if (parent !== block) text += ' '
    block = parent
    parts.push({ node, start: text.length })
    text += node.data
  }
  const pattern = query
    .trim()
    .split(/\s+/u)
    .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('\\s+')
  const match = new RegExp(pattern, 'iu').exec(text)
  if (!match) return
  const start = match.index,
    end = start + match[0].length
  const first = parts.findLast((p) => p.start <= start)
  const last = parts.findLast((p) => p.start < end)
  if (!first || !last || end > last.start + last.node.length) return
  const range = new Range()
  range.setStart(first.node, start - first.start)
  range.setEnd(last.node, end - last.start)
  const rect = range.getBoundingClientRect()
  const area = sheet.getBoundingClientRect()
  if (rect.top < area.top + 15 || rect.bottom > area.bottom - 15)
    sheet.scrollTop += rect.top - area.top - area.height * 0.38
  const highlight = new Highlight(range)
  const token = 'note-match'
  CSS.highlights.set(token, highlight)
  const timer = setTimeout(clear, 7000)
  editor.addEventListener('beforeinput', clear)
  function clear() {
    clearTimeout(timer)
    editor.removeEventListener('beforeinput', clear)
    if (CSS.highlights.get(token) === highlight) CSS.highlights.delete(token)
  }
  return clear
}
