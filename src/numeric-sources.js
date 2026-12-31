// A concordance in the cited text. Matching digits alone say nothing about
// a table's row, column, units, arithmetic or the truth of a claim.
import { tableTarget, tableAnchors } from './table-anchors.js'
import { citationInfo } from './chat-context.js'

const maxText = 32_768
const maxPages = 6
const maxHits = 8
const maxTokens = 16

// Use the original pair's scope, never the reader's current page or draft.
// Only native single-page text selections have usable, unambiguous bounds.
// Lookup results, translated excerpts, visual prompts and comparisons may
// contain numbers added by a model or text from several unrelated places.
function cited(m, q, count) {
  if (
    !Number.isSafeInteger(count) ||
    count < 1 ||
    m?.role !== 'assistant' ||
    q?.role !== 'user' ||
    m.partial ||
    q.partial ||
    m.compare != null ||
    q.compare != null ||
    m.scope !== q.scope ||
    m.page !== q.page ||
    m.image ||
    q.image ||
    m.evidence != null ||
    typeof m.content !== 'string' ||
    m.content.length > maxText ||
    [m, q].some(
      (a) => a.sourcePages != null && (!Array.isArray(a.sourcePages) || a.sourcePages.length > 4096),
    )
  )
    return []
  const e = q.evidence
  if (m.scope === 'selection') {
    if (
      !e ||
      e.image ||
      e.source ||
      e.derived ||
      e.pageBreaks ||
      e.page !== q.page ||
      typeof e.text !== 'string' ||
      !e.text ||
      e.text.length > maxText ||
      !Array.isArray(e.rects) ||
      !e.rects.length ||
      e.rects.length > 2048 ||
      !e.rects[0] ||
      e.rects.some((r) => r?.page !== q.page) ||
      [e, q, m].some(
        (v) => v.sourcePages != null && (v.sourcePages.length !== 1 || v.sourcePages[0] !== q.page),
      )
    )
      return []
  } else if (e != null) return []
  const { cites } = citationInfo(m, count)
  if (m.scope === 'page' || m.scope === 'selection')
    return cites.has(q.page) && (!q.sourcePages || q.sourcePages.includes(q.page)) ? [q.page] : []
  if (m.scope === 'whole' && !q.sourcePages && !m.sourcePages) return [...cites]
  if (!['related', 'readable'].includes(m.scope) || !q.sourcePages) return []
  const allowed = new Set(q.sourcePages)
  return [...cites].filter((n) => allowed.has(n))
}

// Match whole literals only. Preserve signs, exponent, decimal precision,
// grouping and percent units. Skip ambiguous expressions rather than finding
// a positive number inside a negative value, identifier or interval.
const literal =
  /\[p\.\s*\d+\]|\[\d[\d, \-–]{0,48}\]|[+−-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)(?:[eE][+−-]?\d+)?(?:[ \u00a0\u202f]{0,3}[%‰％])?/g
const key = (s) => s.replaceAll('−', '-').replaceAll('％', '%').replace(/\s/g, '')
const label =
  /(?:\b(?:fig(?:ure)?|tab(?:le)?|eq(?:uation)?|sec(?:tion)?|pp?|reference)\.?|图|表|公式|第|§|#)\s*[(（]?\s*$/i
const unit = /^(?:[mun]?s|[kmg]?hz|[kmg]?b|[kcm]?m|kg|px)\b/i
const countUnit = /^\s*(?:次|人|句|组|篇|秒|个|ms\b|s\b|samples?\b|sentences?\b|tokens?\b)/i
function* literals(body, target) {
  for (const { 0: text, index: start } of body.matchAll(literal)) {
    if (text[0] === '[' || text.length > 40 || (target && key(text) !== target)) continue
    const end = start + text.length
    const left = body.slice(Math.max(0, start - 40), start)
    const right = body.slice(end, end + 32)
    if (
      /[\w./{^+−–—-]$|\d,$|[+−][ \t]+$/.test(left) ||
      (/-[ \t]+$/.test(left) && (target || !/(?:^|\n)[ \t]*-[ \t]+$/.test(left))) ||
      /^[\d_}^/]|^[.,]\d|^[+−–—-][\da-z]|^[ \t]*[%‰％]/i.test(right) ||
      (/^[a-z]/i.test(right) && !unit.test(right)) ||
      // A row titled "Reference" can have a measurement in the next
      // text block. Keep structural labels on their own line.
      (label.test(left.slice(left.lastIndexOf('\n') + 1)) && !/[%‰％]$/.test(text)) ||
      /^\s*(?:年|月|日|页|章)/.test(right)
    )
      continue
    // Plain single digits and years are noisy in answers. Submitted table
    // cells can legitimately hold four-digit measurements without units.
    if (!target && /^\d$/.test(text)) continue
    if (!target && /^(?:18|19|20|21)\d\d$/.test(text) && !countUnit.test(right)) continue
    yield { text, start, end }
  }
}

function tokens(body) {
  const found = new Map()
  for (const token of literals(body)) {
    const id = key(token.text)
    if (!found.has(id)) found.set(id, token)
    if (found.size === maxTokens) break
  }
  return [...found.values()]
}

// UTF-16 offsets refer to the untouched message. This path never indexes
// paper text, even when rendering a long history.
export function numericTokens(message, question, pageCount) {
  return cited(message, question, pageCount).length ? tokens(message.content) : []
}

// A block index disambiguates identical values in multiple rows for Reader.go.
// Degrade to the page if the live index and the recorded blocks disagree.
function locate(record, offset, length) {
  const blocks = record?.blocks
  if (!Array.isArray(blocks) || blocks.length > 2048) return
  let start = 0
  for (const [block, b] of blocks.entries()) {
    if (typeof b?.text !== 'string' || !record.body.startsWith(b.text, start)) return
    const end = start + b.text.length
    if (end !== record.body.length && record.body[end] !== '\n') return
    if (start <= offset && offset + length <= end) {
      if (Number.isFinite(b.y) && b.y >= 0 && b.y <= 1) return { block, y: b.y }
      return
    }
    start = end + 1
  }
}

// On demand only. A missing hit is never an assertion about a paper. For a
// selection only the saved selection may appear, even in the surrounding text.
export function numericSources(message, question, pages, text) {
  const result = { hits: [], truncated: false, unavailable: false }
  const numbers = Array.isArray(pages) ? cited(message, question, pages.length) : []
  if (!numbers.length || !tokens(message.content).some((t) => t.text === text))
    return { ...result, unavailable: true }
  result.truncated = numbers.length > maxPages
  const table = !question.evidence && tableTarget(question.content)
  for (const page of numbers.slice(0, maxPages)) {
    const selection = question.evidence
    const record = pages[page - 1]
    const body = selection ? selection.text : record?.body
    if (
      typeof body !== 'string' ||
      body.length > maxText ||
      !body.trim() ||
      (!selection && (record.ocrActive || (record.num != null && record.num !== page)))
    ) {
      result.unavailable = true
      continue
    }
    let anchors
    for (const { text: match, start, end } of literals(body, key(text))) {
      if (result.hits.length === maxHits) return { ...result, truncated: true }
      const position = selection ? { y: selection.rects[0].y } : locate(record, start, match.length)
      const y = position?.y
      if (table && position && anchors === undefined) anchors = tableAnchors(record, table) ?? null
      const cell = anchors?.get(start)
      result.hits.push({
        page,
        before: body.slice(Math.max(0, start - 88), start).replace(/^[\uDC00-\uDFFF]/, ''),
        match,
        ...(cell?.word === match && { cell }),
        after: body.slice(end, end + 88).replace(/[\uD800-\uDBFF]$/, ''),
        block: position?.block ?? -1,
        y: Number.isFinite(y) && y >= 0 && y <= 1 ? y : null,
      })
    }
  }
  return result
}
