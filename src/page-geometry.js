// Page units use PDF points with a top-left origin. Keep a one-to-one record
// of paint operators so the viewer and exporter can withhold translated ink
// without covering the background, chart, line rules or equations.
const I = [1, 0, 0, 1, 0, 0]
const mul = ([a, b, c, d, x, y], [A, B, C, D, X, Y]) => [
  a * A + c * B,
  b * A + d * B,
  a * C + c * D,
  b * C + d * D,
  a * X + c * Y + x,
  b * X + d * Y + y,
]
const norm = (s) =>
  String(s)
    .normalize('NFKC')
    .replace(/[\s\u00ad\u200b-\u200f]/gu, '')
const cached = new WeakMap()
// getOperatorList() returns the unoptimized stream. During rendering PDF.js
// combines paths, images and text setup, so its operator indices can differ.
// Match only the ordered glyph runs. Never suppress a transform, font, path
// or dependency. Chunks can grow and callbacks can repeat after a font loads.
export function textMask(runs, hidden, showText) {
  const omitted = new Set()
  let next = 0,
    ordinal = 0,
    valid = true
  return {
    filter(index, list) {
      if (!list?.fnArray || !list.argsArray) {
        valid = false
        return true
      }
      for (; valid && next <= index; next++) {
        if (list.fnArray[next] !== showText) continue
        const run = runs[ordinal++]
        const glyphs = list.argsArray[next]?.[0]
        if (typeof run?.text !== 'string' || !Array.isArray(glyphs)) {
          valid = false
          break
        }
        // Compare UTF-16 spans in place, including multi-character ligatures.
        let offset = 0
        for (const glyph of glyphs) {
          if (typeof glyph === 'number') continue
          const part = glyph?.unicode || ''
          if (!glyph || typeof part !== 'string' || !run.text.startsWith(part, offset)) {
            valid = false
            break
          }
          offset += part.length
        }
        if (!valid || offset !== run.text.length) valid = false
        else if (hidden.has(run.operator)) omitted.add(next)
      }
      return !omitted.has(index)
    },
    complete: () => valid && ordinal === runs.length && omitted.size === hidden.size,
  }
}

export function pageGeometry(pdfPage, ops) {
  if (cached.has(pdfPage)) return cached.get(pdfPage)
  const promise = collect(pdfPage, ops)
  cached.set(pdfPage, promise)
  promise.catch(() => cached.delete(pdfPage))
  return promise
}
async function collect(page, ops) {
  const { pageWidth: width, pageHeight: height, pageX, pageY } = page.getViewport({ scale: 1 }).rawDims
  const { fnArray: fn, argsArray: args } = await page.getOperatorList()
  const stack = [],
    runs = []
  let s = {
    matrix: I,
    text: I,
    lineX: 0,
    x: 0,
    y: 0,
    size: 0,
    font: null,
    hScale: 1,
    leading: 0,
    rise: 0,
    word: 0,
    letter: 0,
    color: '#171719',
    mode: 0,
  }
  let line = 0
  const move = (dx, dy) => {
    s.x = s.lineX += dx
    s.y += dy
    line++
  }
  const obstacles = []
  for (let i = 0; i < fn.length; i++) {
    const a = args[i] || []
    switch (fn[i]) {
      case ops.save:
        stack.push({ ...s })
        break
      case ops.paintFormXObjectBegin:
        stack.push({ ...s })
        if (a[0]) s.matrix = mul(s.matrix, a[0])
        break
      case ops.restore:
      case ops.paintFormXObjectEnd:
        s = stack.pop() || s
        line++
        break
      case ops.transform:
        s.matrix = mul(s.matrix, a)
        break
      case ops.beginText:
        s.text = I
        s.lineX = s.x = s.y = 0
        line++
        break
      case ops.setTextMatrix:
        s.text = a[0]?.length === 6 ? a[0] : a
        s.lineX = s.x = s.y = 0
        line++
        break
      case ops.setCharSpacing:
        s.letter = a[0]
        break
      case ops.setWordSpacing:
        s.word = a[0]
        break
      case ops.setHScale:
        s.hScale = a[0] / 100
        break
      case ops.setLeading:
        s.leading = -a[0]
        break
      case ops.setTextRise:
        s.rise = a[0]
        break
      case ops.setTextRenderingMode:
        s.mode = a[0]
        break
      case ops.setLeadingMoveText:
        s.leading = a[1]
        move(...a)
        break
      case ops.moveText:
        move(...a)
        break
      case ops.nextLine:
        move(0, s.leading)
        break
      case ops.setFont:
        s.size = a[1]
        try {
          s.font = page.commonObjs.get(a[0])
        } catch {
          s.font = null
        }
        break
      case ops.setFillRGBColor:
        s.color = /^#[0-9a-f]{6}$/i.test(a[0]) ? a[0] : '#171719'
        break
      case ops.paintImageXObject:
      case ops.paintInlineImageXObject: {
        const [a, b, c, d, x, y] = s.matrix
        if (Math.abs(b) + Math.abs(c) < 0.01)
          obstacles.push({ x: x - pageX, y: height + pageY - y - d, w: a, h: d })
        break
      }
      case ops.showText: {
        const m = mul(s.matrix, s.text),
          font = s.font,
          scale = font?.fontMatrix?.[0] || 0.001
        const x = m[0] * s.x + m[2] * (s.y + s.rise) + m[4] - pageX
        const y = height + pageY - (m[1] * s.x + m[3] * (s.y + s.rise) + m[5])
        let advance = 0,
          text = '',
          start = 0,
          from = 0
        const cells = []
        function split(space) {
          cells.push({ text: text.slice(start), start: from, end: advance, space })
          start = text.length
        }
        for (const glyph of a[0] || []) {
          if (typeof glyph === 'number') {
            if (glyph <= -1050) split(glyph)
            advance -= (glyph / 1000) * s.size
            if (glyph <= -1050) from = advance
            continue
          }
          text += glyph.unicode || ''
          advance += glyph.width * s.size * scale + s.letter + (glyph.isSpace ? s.word : 0)
        }
        const width = advance * s.hScale * m[0],
          size = m[3] * s.size
        runs.push({
          operator: i,
          ordinal: runs.length,
          line,
          x,
          y,
          end: x + width,
          width,
          size,
          text,
          key: norm(text),
          color: s.color,
          bold: !!(font?.bold || font?.black),
          italic: !!font?.italic,
          supported:
            !!font &&
            s.mode === 0 &&
            !font.vertical &&
            !font.isType3Font &&
            !page.rotate &&
            Math.abs(m[1]) + Math.abs(m[2]) < 0.001 &&
            width > 0 &&
            size >= 3 &&
            size < 100 &&
            s.size > 0,
          // PDF TJ spacing preserves the original text position without
          // emitting a hidden duplicate of the removed source glyphs.
          advance: (-1000 * advance) / s.size,
        })
        // Tables often pack several cells into one kerning array. Keep
        // exact subset boundaries for safe numeric cell preservation.
        if (cells.length) {
          split()
          const root = runs.at(-1)
          if (cells.every((c) => norm(c.text) && c.end > c.start))
            root.cells = cells.map((part, i) => ({
              ...root,
              cell: i,
              start: part.start,
              x: x + part.start * m[0] * s.hScale,
              end: x + part.end * m[0] * s.hScale,
              ordinal: root.ordinal + (i + 1) / (cells.length + 1),
              text: part.text,
              key: norm(part.text),
              space: part.space,
              advance: (-1000 * (part.end - part.start)) / s.size,
              width: (part.end - part.start) * m[0] * s.hScale,
            }))
        }
        s.x += advance * s.hScale
        break
      }
    }
  }
  const atoms = runs.flatMap((r) => r.cells || r)
  return { width, height, runs, atoms, obstacles }
}
function rank(a, b) {
  return Math.abs(a.y - b.y) < Math.min(a.size, b.size) * 0.32 ? a.x - b.x : a.y - b.y
}
// The geometry belongs to a single immutable PDF page. Reuse its vertical
// index for binding and collision checks, including during export.
const bands = new WeakMap()
const band = (y) => Math.floor(y / 32)
export function nearbyRuns(geometry, top, bottom) {
  let index = bands.get(geometry)
  if (!index) {
    index = { bins: new Map(), size: 0 }
    for (const r of geometry.atoms || geometry.runs) {
      if (!r.key) continue
      const bin = band(r.y)
      if (!index.bins.has(bin)) index.bins.set(bin, [])
      index.bins.get(bin).push(r)
      index.size = Math.max(index.size, Math.abs(r.size))
    }
    bands.set(geometry, index)
  }
  const start = band(top - index.size)
  const end = band(bottom + index.size)
  // Imported PDFs can contain arbitrary coordinates. Never walk an
  // unbounded range of empty bins.
  if (!(end - start < 256) || !Number.isSafeInteger(start) || !Number.isSafeInteger(end))
    return geometry.atoms || geometry.runs
  // Adjacent table cells usually request the same bands. Keep one
  // combined range per page and leave callers free to reorder their copy.
  if (index.start === start && index.end === end) return index.hits.slice()
  const hits = []
  for (let n = start; n <= end; n++) {
    const bucket = index.bins.get(n)
    if (bucket) for (const r of bucket) hits.push(r)
  }
  index.start = start
  index.end = end
  index.hits = hits
  return hits.slice()
}
function rowsOf(runs) {
  const lines = []
  for (const r of runs) {
    const last = lines.at(-1)
    if (last && Math.abs(last.y - r.y) < Math.max(last.size, r.size) * 0.51) {
      if (r.size > last.size) last.y = r.y
      last.x = Math.min(last.x, r.x)
      last.end = Math.max(last.end, r.end)
      last.size = Math.max(last.size, r.size)
    } else lines.push({ x: r.x, y: r.y, end: r.end, size: r.size })
  }
  return lines
}
function match(block, geometry, taken) {
  const { width, height } = geometry
  if (!Number.isFinite(block.x) || !Number.isFinite(block.bottom)) return []
  const x = block.x * width,
    y = block.y * height,
    bottom = block.bottom * height
  const nearby = nearbyRuns(geometry, y - 1, bottom + 2)
  const eligible = (r) =>
    r.key &&
    r.y > y - 1 &&
    r.y <= bottom + Math.max(1.5, r.size * 0.28) &&
    r.x >= x - Math.max(6, r.size * 2) &&
    r.x < width + 1 &&
    !taken.has(r.ordinal)
  const anchor = (r) =>
    Math.abs(r.x - x) <= Math.max(2, r.size * 0.4) &&
    Math.abs(r.y - r.size - y) <= Math.max(2, r.size * 0.55)
  const aligned = (r) => Math.abs(r.y - bottom) <= Math.max(3, r.size * 0.6)
  // Preserve the first anchor in the original search order. An exact
  // one-run label cannot consume any of the other cells on its row.
  const head = nearby.find((r) => anchor(r) && eligible(r))
  if (!head) return []
  const sought = norm(block.text)
  if (!sought) return []
  if (head.key === sought && aligned(head)) return [head]
  const candidates = nearby.filter(eligible)
  const first = candidates.filter(anchor)
  // PDF operator order keeps superscripts and footnote callouts
  // attached to the word that precedes them. Geometry is the fallback
  // when the PDF paints portions of a paragraph out of sequence.
  for (const order of [(a, b) => a.ordinal - b.ordinal, rank]) {
    const sequence = candidates.sort(order)
    for (const start of first) {
      const chosen = []
      let cursor = 0
      for (let k = sequence.indexOf(start); k < sequence.length; k++) {
        const r = sequence[k]
        if (!sought.startsWith(r.key, cursor)) continue
        chosen.push(r)
        cursor += r.key.length
        if (cursor === sought.length) {
          if (aligned(r)) return chosen
          break
        }
      }
    }
  }
  return []
}
export const equivalent = (s, t) => norm(s) === norm(t)
export function bindParagraphs(page, geometry) {
  const taken = new Set()
  return page.blocks.map((block, index) => {
    // OCR currently supplies text only. Coincidence with native glyphs
    // does not establish location and must never authorize hiding ink.
    const runs = page.ocrActive || block.ocrActive ? [] : match(block, geometry, taken)
    for (const r of runs) taken.add(r.ordinal)
    const rows = rowsOf(runs)
    return {
      block,
      index,
      runs,
      rows,
      x: rows[0]?.x ?? block.x * geometry.width,
      y: rows[0]?.y ?? block.bottom * geometry.height,
      supported: runs.length > 0 && runs.every((r) => r.supported),
    }
  })
}
