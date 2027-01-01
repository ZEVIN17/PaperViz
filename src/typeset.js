import { bindParagraphs, equivalent, nearbyRuns } from './page-geometry.js'
import { scientificSpans } from './translation-integrity.js'

const serif = '"Songti SC","Noto Serif CJK SC","SimSun",Georgia,serif'
const sans = '"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",Arial,sans-serif'
const compact = (s) => s?.trim().replace(/\s+/gu, ' ')
const styleFont = (b) => (b.italic ? 'italic ' : '') + (b.bold ? '600 ' : '') + '100px ' + b.family
const prepared = new WeakMap()
export function typography() {
  const ctx = document.createElement('canvas').getContext('2d')
  const cache = new Map()
  // A paragraph uses the same face for thousands of lookups. Partition
  // by face so cache hits need only the token, not a new font + token key.
  let face,
    painted,
    widths,
    count = 0
  function measure(text, style) {
    if (!face || face.family !== style.family || face.bold !== style.bold || face.italic !== style.italic) {
      face = { family: style.family, bold: style.bold, italic: style.italic, font: styleFont(style) }
      widths = cache.get(face.font)
      if (!widths) cache.set(face.font, (widths = new Map()))
    }
    const cached = widths.get(text)
    if (cached !== undefined) return cached
    if (painted !== face.font) painted = ctx.font = face.font
    const width = ctx.measureText(text).width / 100
    if (count >= 24000) {
      cache.clear()
      prepared.set(measure, new Map())
      cache.set(face.font, (widths = new Map()))
      count = 0
    }
    widths.set(text, width)
    count++
    return width
  }
  prepared.set(measure, new Map())
  return measure
}
const punctuation = /^[!?,.。！？，、；：）】》」』%]/u
const tokenPattern =
  /\s+|[+−-]?\d+(?:[.,]\d+)*(?:[‰%])?|[\p{Script=Latin}\p{M}]+(?:[-'’][\p{Script=Latin}\p{M}]+)*|[^\s]/gu
const opening = /[（(「『【《［[“‘〈]\s*$/u
const closing = /^[!?,.;:。！？，、；：）】》」』〉”’%‰)\]］\p{M}⁺⁻⁰¹²³⁴⁵⁶⁷⁸⁹₊₋₀₁₂₃₄₅₆₇₈₉]/u
function groupedWords(text, words) {
  const spans = scientificSpans(text)
  const groups = []
  let pos = 0,
    end = 0,
    i = 0
  for (const [n, word] of words.entries()) {
    while (i < spans.length && spans[i][0] < pos) end = Math.max(end, spans[i++][1])
    if (
      groups.length &&
      (pos < end ||
        opening.test(groups.at(-1)) ||
        closing.test(word) ||
        (word === ' ' && closing.test(words[n + 1] || '')))
    )
      groups[groups.length - 1] += word
    else groups.push(word)
    pos += word.length
  }
  return groups
}
// Measure each token once. Repeatedly measuring a growing line makes a
// long CJK paragraph expensive and fills the font cache with one-off prefixes.
function tokenWidths(text, words, style, measure) {
  const widths = new Float64Array(words.length + 1)
  const limits = new Float64Array(words.length)
  const offsets = new Uint32Array(words.length + 1)
  let minimum = 0
  for (let i = 0; i < words.length; i++) {
    const word = words[i]
    const width = measure(word, style)
    widths[i + 1] = widths[i] + width
    if (i && punctuation.test(word)) limits[i - 1] = widths[i + 1] - widths[i]
    offsets[i + 1] = offsets[i] + word.length
    // Leading spaces can be skipped. A forced single token is confirmed
    // after trimming. Leave both out of the lower bound.
    if (word !== ' ' && word.trim() === word) minimum += width
  }
  return { text, words, widths, limits, offsets, minimum }
}
function lineBreaks(tokens, slots, size, style, measure, pad = 1, target = 0) {
  const { words, widths, limits, offsets } = tokens
  const totalWidth = widths[widths.length - 1]
  // Each accepted run must satisfy the token estimate or the single
  // token check below. Reject only sizes that cannot possibly fit.
  let capacity = 0
  for (const slot of slots) capacity += slot.end - slot.x
  if (tokens.minimum * size > capacity * pad + slots.length * 0.001 * Math.max(1, size) + 0.01) return
  let n = 0
  const fragments = []
  for (const slot of slots) {
    const available = slot.end - slot.x
    const cap = (available * pad) / size
    if (cap <= 0) return
    while (words[n] === ' ') n++
    if (n === words.length) return fragments
    const start = n
    const left = target - fragments.length
    const desired = left > 1 ? Math.min(cap, (totalWidth - widths[n]) / (left - 0.32)) : cap
    while (n < words.length) {
      const estimate = widths[n + 1] - widths[start] + limits[n]
      if (estimate > cap + 0.001 || (n > start && estimate > desired + 0.38)) break
      n++
    }
    // Shaping and kerning are font-specific. Confirm the whole final line
    // at printing precision, and back off at a token boundary if needed.
    if (n === start) n++
    if (fragments.length === slots.length - 1 && n !== words.length) return
    let text, natural
    for (;;) {
      text = tokens.text.slice(offsets[start], offsets[n]).trim()
      if (!text) return
      natural = measure(text, style) * size
      if (natural <= available * pad + 0.001) break
      if (--n <= start) return
    }
    const compress = Math.min(1, available / Math.max(0.01, natural))
    fragments.push({
      text,
      x: slot.x,
      y: slot.y,
      top: slot.y - size * 0.868,
      width: natural * compress,
      size,
      compress,
    })
    if (n === words.length) return fragments
  }
}

// Work with the largest continuous interval left by the original glyphs
// and images. An unrelated superscript can sit *inside* a line's bounds.
function freeInterval(start, end, blockers) {
  if (!blockers.length) return [start, end]
  blockers.sort((a, b) => a[0] - b[0])
  let x = start,
    best = [start, start]
  for (const [left, right] of blockers) {
    if (left >= end) break
    if (left - x > best[1] - best[0]) best = [x, left]
    x = Math.max(x, right)
  }
  return end - x > best[1] - best[0] ? [x, end] : best
}

function availableRows(rows, runs, geometry, painted) {
  const { width, obstacles, height } = geometry
  const owned = new Set(runs)
  const first = rows[0],
    last = rows.at(-1)
  const longest = Math.max(...rows.map((l) => l.end - l.x))
  const right = Math.max(...rows.map((l) => l.end))
  const left = Math.min(...rows.map((l) => l.x))
  const flow =
    rows.length >= 3 &&
    longest >= first.size * 10 &&
    rows.every(
      (row, i) =>
        Math.abs(row.size - first.size) < first.size * 0.16 &&
        row.x - left < first.size * 2.1 &&
        (!i || (row.y - rows[i - 1].y >= row.size && row.y - rows[i - 1].y <= row.size * 1.68)),
    )
  const end = Math.min(width - 2, right + first.size * (flow ? 0.08 : 0.55))
  const near = nearbyRuns(geometry, first.y - first.size, last.y + last.size).filter(
    (r) => r.key && !owned.has(r) && r.end > left && r.x < end,
  )
  // Two short source rows can both grow into the same empty patch. Reserve
  // the actual translated ink as well as the source glyphs until page end.
  // Skip a prefix only while moving down the page. A new column or a
  // backtracking caption must see the complete list again.
  const top = first.y - first.size
  if (top < painted.top) painted.start = 0
  painted.top = top
  for (let i = painted.start; i < painted.lines.length; i++) {
    const r = painted.lines[i]
    if (i === painted.start && r.y + r.size <= top) painted.start++
    else if (r.end > left && r.x < end && r.y + r.size > top && r.y - r.size < last.y + last.size)
      near.push(r)
  }
  function slotFor(row, redistributed = false) {
    const blocks = []
    const top = row.y - row.size * 0.86,
      foot = row.y + row.size * 0.14
    if (row.x < 0 || top < 0 || foot > height) return null
    let limit = flow ? end : Math.min(end, row.x + longest + row.size * 0.55)
    for (const r of near) {
      if (r.end <= row.x || r.x >= end) continue
      const y = r.y - r.size * 0.86,
        bottom = r.y + r.size * 0.14
      // PDF math fonts can report a taller box than their visible
      // glyphs. Newly typeset lines must still clear one another fully.
      const tolerance = r.ink || (redistributed && r.key.length > 2) ? 0.001 : 0.16
      if (Math.min(foot, bottom) - Math.max(top, y) > Math.min(row.size, r.size) * tolerance)
        blocks.push([r.x - 0.5, r.end + 0.5])
    }
    for (const r of obstacles) {
      if (r.x + r.w <= row.x || r.x >= end) continue
      if (r.y >= foot || r.y + r.h <= top) continue
      // Some figures have real text over a shaded cell or background.
      // Confine such labels to the footprint of the original text.
      if (rows.length === 1 && r.x <= row.x && r.x + r.w >= row.end && r.y <= top && r.y + r.h >= foot)
        limit = Math.min(limit, row.end)
      else blocks.push([r.x - 0.8, r.x + r.w + 0.8])
    }
    const [x, stop] = freeInterval(row.x, limit, blocks)
    if (stop <= x) return null
    return { ...row, x, end: stop }
  }
  const slots = rows.map((row) => slotFor(row))
  if (slots.some((s) => !s)) return null
  return { slots, flow, slotFor, left }
}

// Distribute shorter prose inside its own unobstructed column. Keep the
// first baseline anchored, never enlarge gaps between labels or table cells.
function balance(lines, tokens, area, style, measure) {
  const { slots, slotFor, left } = area
  const n = lines.length
  if (n < 2 || n >= slots.length) return lines
  const first = slots[0],
    last = slots.at(-1),
    size = lines[0].size
  const height = last.y - first.y
  const minLines = 1 + Math.ceil(height / (size * 1.5))
  const coverage = (tokens.widths.at(-1) * size) / (first.end - first.x)
  const target = Math.min(slots.length, Math.max(n, Math.min(minLines, Math.ceil(coverage / 0.66))))
  // A new baseline may meet a superscript or a formula missed by the
  // source rows. Recheck each new line before committing the paragraph.
  for (const count of new Set([target, Math.max(n, target - 1), n])) {
    const step = Math.min(size * 1.5, height / (count - 1))
    const rows = Array.from({ length: count }, (_, i) =>
      slotFor(
        {
          x: i ? left : first.x,
          y: first.y + i * step,
          size,
        },
        true,
      ),
    )
    if (rows.some((row) => !row)) continue
    const balanced = lineBreaks(tokens, rows, size, style, measure, 1, count)
    if (balanced?.length === count && balanced.at(-1).y >= lines.at(-1).y) return balanced
  }
  return lines
}
// A single changed translation can trigger a refit of the whole page.
// Reuse only font-dependent measurements from this typography context.
// Every fit still checks line widths, neighboring ink, and obstacles.
function tokensFor(value, style, measure, multiple) {
  const cache = multiple && value.length <= 768 && prepared.get(measure)
  const key = cache && styleFont(style) + '\n' + value
  if (cache && cache.has(key)) return cache.get(key)
  const words = value.match(tokenPattern) || []
  const groups = multiple && groupedWords(value, words)
  const plain = tokenWidths(value, words, style, measure)
  const grouped = groups && groups.length < words.length && tokenWidths(value, groups, style, measure)
  const snippets =
    multiple &&
    value
      .match(/[^。！？!?]+(?:[。！？!?]+|$)/gu)
      ?.map((t) => t.trim())
      .filter(Boolean)
  const result = { plain, grouped, snippets }
  if (cache) {
    if (cache.size >= 48) cache.delete(cache.keys().next().value)
    cache.set(key, result)
  }
  return result
}
function fit(item, value, geometry, measure, painted) {
  const { rows, runs } = item
  const style = {
    color: runs[0].color,
    family: runs[0].bold || rows[0].size < 9.5 ? sans : serif,
    bold: runs[0].bold,
    italic: runs[0].italic,
  }
  const area = availableRows(rows, runs, geometry, painted)
  if (!area) return null
  const { slots, flow } = area
  const base = Math.min(...rows.map((r) => r.size))
  const min = Math.min(base, Math.max(7, base * 0.76))
  // A row of a two-column list can be a complete sentence. Avoid packing
  // two translated entries onto a line just because they became shorter.
  const { plain, grouped, snippets } = tokensFor(value, style, measure, slots.length > 1)
  const preserve =
    snippets?.length === rows.length &&
    snippets.join('').replace(/\s/g, '') === value.replace(/\s/g, '') &&
    rows.every((row) =>
      /[.!?。！？]$/u.test(runs.filter((r) => Math.abs(r.y - row.y) < row.size * 0.35).at(-1)?.key || ''),
    )
  const sentences =
    preserve && snippets.map((s) => tokenWidths(s, s.match(tokenPattern) || [], style, measure))
  const clear = (lines) =>
    lines.every((line, i) => {
      if (!i) return true
      const prev = lines[i - 1]
      return (
        Math.abs(line.y - prev.y) >= line.size * 0.96 ||
        prev.x + prev.width <= line.x ||
        line.x + line.width <= prev.x
      )
    })
  // Preserve type hierarchy and hard minimums. Overflow becomes a linked
  // note rather than silently reducing a dense table to illegible type.
  // Footnotes and small table labels can already be at the size floor.
  // Try each compression allowance once instead of refitting the same size.
  const steps = base === min ? 0 : 8
  for (const pad of [1, 1.05])
    for (let step = 0; step <= steps; step++) {
      const size = base - ((base - min) * step) / 8
      if (preserve) {
        const rows = slots.map(
          (slot, i) => lineBreaks(sentences[i], [slot], size, style, measure, pad)?.[0],
        )
        if (rows.every(Boolean) && clear(rows)) return { fragments: rows, style }
      }
      const better = grouped && lineBreaks(grouped, slots, size, style, measure, pad)
      const fragments = better || lineBreaks(plain, slots, size, style, measure, pad)
      if (fragments && clear(fragments)) {
        // Keep a one-character tail from stranding the end of a title.
        if (
          slots.length === 2 &&
          fragments.length === 2 &&
          size >= 13 &&
          fragments[1].width < fragments[0].width * 0.25 &&
          !preserve
        ) {
          const title = lineBreaks(better ? grouped : plain, slots, size, style, measure, 1, 2)
          if (title?.length === 2 && clear(title)) return { fragments: title, style }
        }
        return {
          fragments:
            flow && !preserve
              ? balance(fragments, better ? grouped : plain, area, style, measure)
              : fragments,
          style,
        }
      }
    }
  return null
}
export function typeset(page, geometry, measure, bindings = bindParagraphs(page, geometry)) {
  const items = [],
    painted = { lines: [], start: 0, top: -Infinity },
    hidden = new Set()
  const { width, height } = geometry
  for (const bound of bindings) {
    const { block, rows, index } = bound
    const value = compact(page.translations?.[index])
    const item = {
      ...bound,
      value,
      kind: !value ? 'pending' : equivalent(value, block.text) ? 'kept' : 'note',
    }
    if (item.kind === 'note' && bound.supported && !page.ocrActive && !block.ocrActive) {
      const placed = fit(bound, value, geometry, measure, painted)
      if (placed) {
        item.kind = 'placed'
        Object.assign(item, placed)
        for (const { x, y, size, width } of placed.fragments)
          painted.lines.push({ x, y, size, end: x + width, ink: true })
        for (const r of bound.runs) hidden.add(r.operator)
      }
    }
    if (page.ocrActive || block.ocrActive) {
      item.rects = []
      items.push(item)
      continue
    }
    const rects = rows.length
      ? rows
      : [
          {
            x: Math.max(0, (block.x || 0.06) * width),
            end: width * 0.93,
            y: Math.max(10, (block.bottom || block.y || 0.08) * height),
            size: 11,
          },
        ]
    item.rects = rects.map((r) => ({
      page: page.num,
      x: r.x / width,
      y: Math.max(0, (r.y - r.size * 0.92) / height),
      w: Math.max(1, r.end - r.x) / width,
      h: (r.size * 1.08) / height,
    }))
    items.push(item)
  }
  // Skipping a paint operator also skips its advance. When glyphs later
  // in the line depend on that advance or a table row shares one TJ,
  // render an independently rewritten, one-page vector plate.
  const partial = new Map()
  for (const item of items)
    if (item.kind === 'placed')
      for (const r of item.runs) {
        if (r.cell === undefined) continue
        if (!partial.has(r.operator)) partial.set(r.operator, new Set())
        partial.get(r.operator).add(r.cell)
      }
  let requiresPlate = partial.size > 0
  if (!requiresPlate) {
    const retained = new Set()
    for (let i = geometry.runs.length - 1; i >= 0; i--) {
      const r = geometry.runs[i]
      if (hidden.has(r.operator) && retained.has(r.line)) {
        requiresPlate = true
        break
      }
      if (!hidden.has(r.operator) && r.key) retained.add(r.line)
    }
  }
  return {
    items,
    width,
    height,
    hidden,
    partial,
    requiresPlate,
    geometry,
    notes: items.filter((x) => x.kind === 'note'),
  }
}
export const positionedStyle = (fragment, style, unit = 'px') => ({
  position: 'absolute',
  left: fragment.x + unit,
  top: fragment.top + unit,
  fontSize: fragment.size + unit,
  lineHeight: '1',
  color: style.color,
  fontFamily: style.family,
  fontStyle: style.italic ? 'italic' : 'normal',
  fontWeight: style.bold ? '600' : '400',
  whiteSpace: 'pre',
  transformOrigin: 'left top',
  transform: 'scaleX(' + fragment.compress + ')',
})
