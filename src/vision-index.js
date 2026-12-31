// Track literal source locations separately from suggested crops and related text.
const figure =
  /^(Fig(?:ure)?\.?|Table|图|表)\s*(S?\d+(?:[.-]\d+)*[a-z]?|[IVXL]+)(?=\s|[.．:：—–）(]|$|[\u3400-\u9fff])/iu
const marker =
  /(?:\b(fig(?:ure)?s?\.?|tables?|eq(?:uation)?s?\.?)|([图表式]))\s*(?:[（(]\s*)?(S?\d+(?:[.-]\d+)*[a-z]?|[IVXL]+)\b/giu
const eqId = /^[（(]\s*(\d+(?:\.\d+)*[a-z]?)\s*[)）]$/
const types = (tag) => (/^(?:表|t)/i.test(tag) ? 'table' : /^(?:式|e)/i.test(tag) ? 'eq' : 'fig')
const continuation =
  /\s*(?:,\s*(?:(?:and|or)\s+)?|(?:and|or)\s+|[&、与和及]\s*)(?:[（(]\s*)?(S?\d{1,3}(?:[.-]\d{1,3})*[a-z]?|[IVXL]+)\b[）)]?/iuy
function addTag(result, key, n, wanted) {
  const tag = key + n.toLowerCase()
  const parent = /[0-9][a-z]$/i.test(n) ? tag.slice(0, -1) : null
  if (result) {
    result.add(tag)
    if (parent) result.add(parent)
  }
  return wanted && (tag === wanted || parent === wanted)
}
export function tags(text) {
  const result = new Set()
  scanTags(text, result)
  return result
}
// Use the same recognition rules for the index and for highlighting a
// particular mention, including plural lists such as “Figs. 1, 2 and 3”.
function scanTags(text, result, wanted) {
  for (const match of text.matchAll(marker)) {
    const [, en, zh, n] = match
    const key = types(en || zh)
    let at = match.index + match[0].length
    if (/[)）]/.test(text[at]) && /[(（]/.test(match[0])) at++
    if (addTag(result, key, n, wanted)) return [match.index, at]
    // A singular English label followed by a number often introduces a
    // quantity (e.g. "Table 1 and 24 trials"). Only expand explicit lists.
    if (!zh && !/s\.?$/i.test(en)) continue
    for (let i = 0; i < 16; i++) {
      continuation.lastIndex = at
      const next = continuation.exec(text)
      if (!next) break
      at = continuation.lastIndex
      if (addTag(result, key, next[1], wanted)) return [match.index, at]
    }
  }
  for (const match of text.matchAll(/\[(\d+(?:\s*,\s*\d+){0,15})\]/g)) {
    for (const n of match[1].split(',')) {
      const tag = 'ref' + n.trim()
      result?.add(tag)
      if (tag === wanted) return [match.index, match.index + match[0].length]
    }
  }
}
// Reuse caption text between keystrokes. Only the current catalogue keeps
// these strings alive. A replaced page or edited caption invalidates its row.
const searchRows = new WeakMap()

// Exact source numbers work across the language of the PDF and the UI.
// “图 1” should select Figure 1 rather than every caption mentioning it.
export function searchSources(targets, kind, keyword) {
  const query = keyword.trim().toLowerCase()
  const accepts = (b) => kind === 'all' || b.kind === kind
  if (!query) return kind === 'all' ? targets : targets.filter(accepts)
  const label =
    /^(?:fig(?:ure)?\.?|table|eq(?:uation)?\.?|[图表式]|公式)\s*[（(]?(?:s?\d+(?:[.-]\d+)*[a-z]?|[ivxl]+)[）)]?$/i
  if (label.test(query)) {
    const tag = tags(query).values().next().value
    if (tag) return targets.filter((b) => accepts(b) && b.tag === tag)
  }
  let rows = searchRows.get(targets)
  if (!rows) {
    rows = []
    searchRows.set(targets, rows)
  }
  return targets.filter((b, i) => {
    if (!accepts(b)) return false
    const row = rows[i]
    if (row && row.page === b.page && row.text === b.text) return row.search.includes(query)
    const search = ('p. ' + b.page + ' ' + b.text).toLowerCase()
    rows[i] = { page: b.page, text: b.text, search }
    return search.includes(query)
  })
}

// Keep text and emphasis aligned with the source. A figure may first appear
// several sentences into a long paragraph, beyond a fixed prefix.
function labelRange(text, label) {
  // A normal image label is at most 42 characters. Don't construct patterns
  // from arbitrary older pin metadata.
  if (typeof label !== 'string' || label.length > 42 || !label.trim()) return
  const token = label
    .trim()
    .split(/[\s-]+/u)
    .map((part) => RegExp.escape(part))
    .join('[\\s-]+')
  const word = /[\u3400-\u9fff]/.test(label) ? token : '(?<![a-z0-9])' + token + '(?![a-z0-9])'
  const found = new RegExp(word, 'iu').exec(text)
  if (found) return [found.index, found.index + found[0].length]
}
export function mentionExcerpt(text, tag, label, limit = 285) {
  const hit = label ? labelRange(text, label) : tag && scanTags(text, null, tag)
  const [from, to] = hit || [0, 0]
  let start = Math.max(0, Math.min(text.length - limit, from - Math.floor(limit / 3)))
  let end = Math.max(start + limit, to)
  // Avoid incomplete words at either end without excluding the match.
  if (start && /[a-z0-9]/i.test(text[start - 1]) && /[a-z0-9]/i.test(text[start])) {
    const space = text.slice(start, Math.min(from, start + 28)).search(/\s/)
    if (space >= 0) start += space + 1
  }
  if (end < text.length && /[a-z0-9]/i.test(text[end - 1]) && /[a-z0-9]/i.test(text[end])) {
    const space = text.lastIndexOf(' ', end)
    if (space >= Math.max(to, end - 28)) end = space
  }
  if (start < from && /[\uDC00-\uDFFF]/.test(text[start])) start++
  if (end > to && /[\uD800-\uDBFF]/.test(text[end - 1])) end--
  return {
    before: (start > 0 ? '…' : '') + text.slice(start, from),
    marked: text.slice(from, to),
    after: text.slice(to, end) + (end < text.length ? '…' : ''),
  }
}

export function targetFor(targets, text, page) {
  for (const tag of tags(text)) {
    let nearest
    for (const source of targets) {
      if (source.tag !== tag) continue
      if (!nearest || Math.abs(source.page - page) < Math.abs(nearest.page - page)) nearest = source
    }
    if (nearest) return nearest
  }
}
const trim = (s) => String(s).replace(/\s+/g, ' ').trim()
export function classify(b) {
  // Most blocks are prose. Check the required prefix or equation symbol
  // before collapsing whitespace throughout a potentially long paragraph.
  if (!/^\s*(?:fig|table|图|表|\[|[（(])|[=≈≠≤≥∫∑]/iu.test(b.text)) return null
  const text = trim(b.text),
    m = figure.exec(text)
  if (m) {
    const tail = text.slice(m[0].length).trimStart()
    // Punctuation immediately after the label is strong evidence. A sentence
    // about a figure is not a second caption.
    if (
      /^[.:：．—–]/.test(tail) ||
      (/^[图表]/.test(m[1]) && !/^(?:中|所示|可见|显示|给出|展示|表明|说明)/.test(tail)) ||
      !tail
    ) {
      const kind = types(m[1])
      return { kind, tag: kind + m[2].toLowerCase(), label: m[0] }
    }
  }
  const ref = /^\[(\d+)\]\s+[\p{L}]/u.exec(text)
  if (ref) return { kind: 'ref', tag: 'ref' + ref[1], label: '[' + ref[1] + ']' }
  const eq = eqId.exec(text)
  if (eq && b.x > 0.32) return { kind: 'eq', tag: 'eq' + eq[1], label: text }
  if (
    text.length < 145 &&
    /[=≈≠≤≥∫∑]/.test(text) &&
    !/[?!。！]$/.test(text) &&
    (/^[^\s]{1,14}\s*[=≈≤≥]/.test(text) || /∫|∑/.test(text))
  ) {
    const trailing = /[（(]\s*(\d+(?:\.\d+)*[a-z]?)\s*[)）]$/i.exec(text)
    if (trailing && /\s$/.test(text.slice(0, trailing.index)))
      return { kind: 'eq', tag: 'eq' + trailing[1].toLowerCase(), label: trailing[0] }
    return { kind: 'eq', label: text.slice(0, 28) }
  }
  return null
}
// The indexer keeps unchanged page identities between batches. OCR replaces
// the page, so corrections do not reuse the old classification. Keep combined
// filtering per catalogue, since a later page can disambiguate a caption.
const pagesByIdentity = new WeakMap()
function pageIndex(page) {
  const cached = pagesByIdentity.get(page)
  if (cached && cached.source === page.blocks && cached.num === page.num) return cached
  const entries = [],
    mentions = new Map(),
    blocks = []
  for (const [i, b] of page.blocks.entries()) {
    const obj = { ...b, page: page.num, key: page.num + '-' + i }
    blocks.push(obj)
    const target = classify(b)
    if (target) {
      const prev = entries.at(-1)
      if (
        target.kind === 'eq' &&
        target.tag &&
        prev?.kind === 'eq' &&
        !prev.tag &&
        prev.page === page.num &&
        Math.abs(prev.bottom - obj.bottom) < 0.017
      ) {
        Object.assign(prev, target, { text: prev.text + ' ' + b.text })
      } else entries.push({ ...obj, ...target })
    }
    if ((!target || target.kind === 'ref') && /\b(?:fig|table|eq)|[图表式]|\[\d/iu.test(b.text))
      for (const tag of tags(b.text)) {
        if (target?.tag === tag) continue
        if (!mentions.has(tag)) mentions.set(tag, [])
        mentions.get(tag).push(obj)
      }
  }

  const result = { entries, mentions, blocks, source: page.blocks, num: page.num }
  pagesByIdentity.set(page, result)
  return result
}
export function catalogue(pages) {
  const entries = [],
    mentions = new Map(),
    parts = []
  for (const page of pages) {
    if (!page) continue
    const part = pageIndex(page)
    for (const e of part.entries) entries.push(e)
    parts.push(part.blocks)
    for (const [tag, refs] of part.mentions) {
      const group = mentions.get(tag)
      if (!group) mentions.set(tag, refs.slice())
      else for (const ref of refs) group.push(ref)
    }
  }

  const explicit = new Set()
  for (const e of entries)
    if (e.tag && /[:：]/.test(e.text.slice(0, e.label.length + 2))) explicit.add(e.tag)
  const filtered = entries.filter((e) => {
    if (!explicit.has(e.tag) || !/^\.\s/.test(e.text.slice(e.label.length))) return true
    if (!mentions.has(e.tag)) mentions.set(e.tag, [])
    mentions.get(e.tag).push(e)
    return false
  })
  // Bound argument count when combining a very long document.
  if (parts.length < 1024) return { entries: filtered, mentions, blocks: [].concat(...parts) }
  const blocks = new Array(parts.reduce((n, part) => n + part.length, 0))
  let at = 0
  for (const part of parts) for (const block of part) blocks[at++] = block
  return { entries: filtered, mentions, blocks }
}
const clamp = (a, lo, hi) => Math.max(lo, Math.min(hi, a))
export function frameFor(item, lines) {
  const y = item.y || 0
  if (!item.kind || item.kind === 'ref' || !lines?.length) return null

  // Match the earlier stable sort on equal distances. Collect potential
  // subfigure labels and check for a neighbouring column in the same pass.
  let nearest,
    distance = 0.018,
    other = false
  const parts = []
  for (const l of lines) {
    const delta = Math.abs(l.y - y)
    if (delta < distance && Math.abs(l.x - item.x) < 0.035) {
      nearest = l
      distance = delta
    }
    if (item.kind === 'fig' && l.y < y && l.y > y - 0.4 && /^\([a-h]\)\s/i.test(l.text)) parts.push(l)
    if (delta < 0.16 && l.x >= 0.47 && l.x < 0.67 && l.w > 0.21) other = true
  }
  const multipart = parts.length > 1
  const across = multipart || (nearest && nearest.x < 0.41 && nearest.x + nearest.w > 0.57)
  const single = !other || across
  const left = single ? 0.025 : item.x >= 0.475 ? 0.493 : 0.045,
    right = single ? 0.975 : item.x >= 0.475 ? 0.965 : 0.51
  let top, bottom
  if (item.kind === 'eq') {
    top = y - 0.042
    bottom = (item.bottom || y) + 0.037
  } else {
    const above = [],
      below = []
    for (const l of lines) {
      if (!(l.x >= left - 0.01 && l.x < right - 0.018)) continue
      if (l.bottom < y - 0.003 && l.bottom > y - 0.62) above.push(l)
      if (l.y >= (item.bottom || y) - 0.001 && l.y < y + 0.6) below.push(l)
    }
    const prose = (l) => l.text.trim().length > 42 && l.w > 0.23 && !/\d+(?:\.\d+)?\s+\d+/.test(l.text)
    const barrier = (l) => prose(l) || figure.test(l.text) || l.bottom - l.y > 0.032
    const before = Math.max(
      0.025,
      y - 0.59,
      ...above.filter(barrier).map((l) => l.bottom + Math.max(0.006, (l.bottom - l.y) * 0.33)),
    )
    const after = Math.min(0.975, y + 0.58, ...below.filter(barrier).map((l) => l.y - 0.006))
    const family = (rows) => rows.filter((l) => /\d/.test(l.text) && l.text.length < 26).length
    const up = above.filter((l) => l.y >= before),
      down = below.filter((l) => l.y <= after)
    const under =
      item.kind === 'table'
        ? (family(down) >= 4 && family(down) > family(up)) || (y - before < 0.042 && after - y > 0.09)
        : y - before < 0.06 && after - y > 0.1
    if (multipart) {
      top = Math.max(0.025, Math.min(...parts.map((c) => c.y)) - 0.25)
      bottom = Math.max(y + 0.037, Math.min(item.bottom || y + 0.035, y + 0.13)) + 0.012
    } else if (under) {
      top = y - 0.016
      bottom = after
    } else {
      top = before
      bottom = Math.max(y + 0.024, Math.min(item.bottom || y + 0.035, y + 0.13)) + 0.014
    }
    if (item.kind === 'table' && across && top > y - 0.08) {
      const rightText = above.filter((l) => l.x > 0.51 && l.w > 0.16)
      const pairs = above.filter(
        (l) => l.x < 0.3 && l.w > 0.29 && rightText.some((r) => Math.abs(l.y - r.y) < 0.003),
      )
      if (pairs.length >= 5) top = Math.max(0.025, Math.min(...pairs.map((p) => p.y)) - 0.042)
    }
    if (item.kind === 'fig' && !under && y - top > 0.092) bottom = y - 0.006
    if (bottom - top < 0.06) return null
  }
  top = clamp(top, 0, 0.95)
  bottom = clamp(bottom, top + 0.05, 1)
  return { x: left, y: top, w: right - left, h: bottom - top }
}
export function linesIn(rect, lines) {
  if (!rect) return []
  return lines.filter(
    (l) =>
      l.y >= rect.y - 0.004 &&
      l.bottom <= rect.y + rect.h + 0.006 &&
      l.x >= rect.x - 0.006 &&
      l.x + l.w < rect.x + rect.w + 0.012,
  )
}
export function labelsIn(item, rect, lines) {
  if (!rect) return []
  return linesIn(rect, lines)
    .filter(
      (l) =>
        l.text.trim().length >= 2 &&
        l.text.trim().length <= 42 &&
        l.w > 0.009 &&
        l.w < 0.38 &&
        /[\p{L}\d]/u.test(l.text) &&
        Math.abs(l.y - item.y) > 0.011 &&
        !/^\d{1,3}$/.test(l.text),
    )
    .sort((a, b) => (Math.abs(a.y - b.y) < 0.006 ? a.x - b.x : a.y - b.y))
    .slice(0, 100)
}
export function textMatches(all, label, source) {
  if (!label || label.length < 2) return []
  const spaces = /[\s-]+/gu
  const phrase = label.trim().toLowerCase().replace(spaces, ' ')
  if (!phrase || /^[0-9.,+%()−\s]+$/.test(phrase)) return []
  const cjk = /[\u3400-\u9fff]/.test(phrase)
  // Folding whitespace and hyphens cannot create a non-space run.
  const anchor = phrase.split(' ').reduce((a, b) => (a.length >= b.length ? a : b))
  const result = []
  for (const b of all) {
    if (b.key === source.key || b.text.length < Math.max(label.length + 10, 30)) continue
    const lower = b.text.toLowerCase()
    if (!lower.includes(anchor)) continue
    const hay = lower.replace(spaces, ' ')
    let i = hay.indexOf(phrase)
    while (i >= 0) {
      if (cjk || (!/[a-z0-9]/i.test(hay[i - 1] || '') && !/[a-z0-9]/i.test(hay[i + phrase.length] || ''))) {
        result.push(b)
        break
      }
      i = hay.indexOf(phrase, i + 1)
    }
    if (result.length === 16) break
  }
  return result
}
export function cropURL(canvas, rect) {
  const out = document.createElement('canvas')
  out.width = Math.max(1, Math.round(canvas.width * rect.w))
  out.height = Math.max(1, Math.round(canvas.height * rect.h))
  out
    .getContext('2d')
    .drawImage(canvas, -Math.round(canvas.width * rect.x), -Math.round(canvas.height * rect.y))
  return out.toDataURL('image/png')
}

// Only structured metadata can grant a page link. A page-looking string inside
// a caption, an old pin title or a matched paragraph never expands this set.
export function figureEvidence(q, matches, paper, total) {
  const validPage = (n) => Number.isInteger(n) && n >= 1 && n <= total
  if (q.paper !== paper || !validPage(q.page)) return null
  const rows = matches.filter((b) => (!b.paper || b.paper === paper) && validPage(b.page)).slice(0, 3)
  const source = [q.labelInFigure, q.sourceText].filter(Boolean).join(' · ')
  return {
    page: q.page,
    sourcePages: [...new Set([q.page, ...rows.map((b) => b.page)])],
    image: q.image,
    imageScope: q.imageScope,
    source: q.source,
    text: [
      '[p. ' + q.page + '] ' + source,
      ...rows.map((b) => {
        const { before, marked, after } = mentionExcerpt(b.text, q.tag, q.labelInFigure, 440)
        return '[p. ' + b.page + '] ' + before + marked + after
      }),
    ]
      .join('\n')
      .trim(),
  }
}
