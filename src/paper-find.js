// Some embedded CJK fonts expose Kangxi radicals where a keyboard
// produces the unified Han ideograph. These 214 mappings are one UTF-16
// unit each. Never normalize the whole page (e.g. x² and x2 must differ).
const foldRadicals = (text) => text.replace(/[\u2f00-\u2fd5]/gu, (c) => c.normalize('NFKC'))
// Expand the short query once, instead of normalizing every PDF page for
// every keystroke. Only these single-unit pairs are interchangeable.
let pairs
function radicalPair(c) {
  if (!pairs) {
    pairs = new Map()
    for (let i = 0x2f00; i <= 0x2fd5; i++) {
      const radical = String.fromCharCode(i)
      const han = radical.normalize('NFKC')
      pairs.set(han, '[' + han + radical + ']')
    }
  }
  return pairs.get(c) || c
}

// Search the indexed reading order. Offsets always address the original UTF-16
// string. Lowercasing an entire page can move everything after e.g. U+0130.
export function paperMatcher(input) {
  const query = foldRadicals(input.trim())
  if (!query || query.length > 1024) return null
  const pattern = query
    .split(/\s+/u)
    .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('\\s+')
    .replace(/[\u3400-\u9fff]/gu, radicalPair)
  const expression = new RegExp(pattern, 'giu')
  const fixed = !/\s/u.test(query)
  // A first keystroke can match hundreds of thousands of letters.
  // K and S also match K and ſ in Unicode mode, so keep them on the regex path.
  const single = /^[a-z]$/i.test(query) && !/[ks]/i.test(query)
  const upper = single && query.toUpperCase()
  const lower = single && query.toLowerCase()
  // While indexing, new batches reuse the exact page objects already searched.
  const cache = new WeakMap()
  return function* search(pages) {
    let until = performance.now() + 3
    const groups = new Map()
    let offsets = new Uint32Array(64)
    let size = 0
    function add(start, end) {
      if (size === offsets.length) {
        const grown = new Uint32Array(size * 2)
        grown.set(offsets)
        offsets = grown
      }
      offsets[size++] = start
      offsets[size++] = end
    }
    let total = 0
    for (const page of pages) {
      if (!page?.body) continue
      if (performance.now() >= until) {
        yield
        until = performance.now() + 3
      }
      let positions = cache.get(page)
      if (!positions) {
        const body = page.body
        size = 0
        if (single) {
          let a = body.indexOf(upper),
            b = body.indexOf(lower)
          while (a >= 0 || b >= 0) {
            if (b < 0 || (a >= 0 && a < b)) {
              add(a, a + 1)
              a = body.indexOf(upper, a + 1)
            } else {
              add(b, b + 1)
              b = body.indexOf(lower, b + 1)
            }
          }
        } else if (fixed) {
          // Literal terms need no match objects. Whitespace can vary in length.
          while (expression.test(body)) add(expression.lastIndex - query.length, expression.lastIndex)
        } else {
          for (let m; (m = expression.exec(body));) add(m.index, expression.lastIndex)
        }
        positions = offsets.slice(0, size)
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

const orderedGroups = new WeakMap()
export function resultSlice(results, from, limit) {
  const items = []
  if (!results) return items
  let groups = orderedGroups.get(results)
  if (!groups) {
    groups = Array.from(results.groups.values())
    orderedGroups.set(results, groups)
  }
  let left = 0,
    right = groups.length
  while (left < right) {
    const middle = (left + right) >>> 1
    if (groups[middle].first <= from) left = middle + 1
    else right = middle
  }
  let row = Math.max(0, left - 1)
  for (; row < groups.length; row++) {
    const { page, positions, first } = groups[row]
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
