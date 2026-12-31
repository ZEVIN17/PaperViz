// Some embedded CJK fonts expose Kangxi radicals where a keyboard
// produces the unified Han ideograph. These 214 mappings are one UTF-16
// unit each. Never normalize the whole page (e.g. x² and x2 must differ).
const foldRadicals = (text) => text.replace(/[\u2f00-\u2fd5]/gu, (c) => c.normalize('NFKC'))

// Search the indexed reading order. Offsets always address the original UTF-16
// string. Lowercasing an entire page can move everything after e.g. U+0130.
export function paperMatcher(input) {
  const query = foldRadicals(input.trim())
  if (!query || query.length > 1024) return null
  const pattern = query
    .split(/\s+/u)
    .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('\\s+')
  const expression = new RegExp(pattern, 'giu')
  // While indexing, new batches reuse the exact page objects already searched.
  const cache = new WeakMap()
  return function* search(pages) {
    let until = performance.now() + 3
    const groups = new Map()
    let total = 0
    for (const page of pages) {
      if (!page?.body) continue
      if (performance.now() >= until) {
        yield
        until = performance.now() + 3
      }
      let positions = cache.get(page)
      if (!positions) {
        const body = foldRadicals(page.body)
        const pairs = []
        for (let m; (m = expression.exec(body));) pairs.push(m.index, m.index + m[0].length)
        positions = Uint32Array.from(pairs)
        cache.set(page, positions)
      }
      if (positions.length) {
        groups.set(page.num, { page, positions, first: total })
        total += positions.length / 2
      }
    }
    return { groups, total }
  }
}

export function resultSlice(results, from, limit) {
  const items = []
  if (!results) return items
  for (const { page, positions, first } of results.groups.values()) {
    if (first >= from + limit) break
    for (let i = Math.max(0, from - first); i < positions.length / 2 && items.length < limit; i++) {
      const start = positions[i * 2],
        end = positions[i * 2 + 1]
      items.push({ page, start, end, index: first + i, local: i })
    }
  }
  return items
}

// PDF.js can divide a single word between fonts, or omit inter-word spaces.
// Walk non-whitespace text in order, accepting only an exact whole-page
// correspondence. Never infer coordinates from OCR or a divergent index.
export function findRanges(surface, group, active) {
  const { page, positions } = group
  if (page.ocrActive) return []
  const ranges = []
  const body = page.body
  // Common letters in dense appendices must not create unlimited live Ranges.
  const lower = Math.max(0, (active?.local || 0) - 128)
  let i = lower,
    offset = 0,
    start
  const advance = () => {
    while (offset < body.length && /\s/u.test(body[offset])) offset++
  }
  for (const span of surface.querySelectorAll('.textLayer span:not(.markedContent)')) {
    const node = span.firstChild
    if (!node) continue
    if (node.nodeType !== Node.TEXT_NODE || node.nextSibling) return []
    for (let j = 0; j < node.length; j++) {
      if (/\s/u.test(node.data[j])) continue
      advance()
      if (
        body[offset] !== node.data[j] &&
        (offset >= body.length || foldRadicals(body[offset]) !== foldRadicals(node.data[j]))
      )
        return []
      if (offset === positions[i * 2]) start = { node, j }
      if (++offset === positions[i * 2 + 1] && i < lower + 256 && start) {
        ranges.push({ start, node, end: j + 1, current: i === active?.local })
        start = null
        i++
      }
    }
  }
  advance()
  if (offset !== body.length) return []
  return ranges.map(({ start, node, end, current }) => {
    const range = new Range()
    range.setStart(start.node, start.j)
    range.setEnd(node, end)
    return { range, current }
  })
}

// Custom highlights leave the selectable PDF text and saved marks untouched.
// Each mounted page releases only its own ranges.
export function highlightFind(surface, group, active, locate) {
  const installed = []
  let target
  if (CSS.highlights) {
    for (const { range, current } of findRanges(surface, group, active)) {
      const name = current ? 'paper-current' : 'paper-match'
      if (!CSS.highlights.has(name)) CSS.highlights.set(name, new Highlight())
      CSS.highlights.get(name).add(range)
      installed.push([name, range])
      if (current) target = range
    }
  }
  if (active) locate.current(active, target)
  return () => {
    for (const [name, range] of installed) {
      const list = CSS.highlights.get(name)
      if (list?.delete(range) && !list.size) CSS.highlights.delete(name)
    }
  }
}
