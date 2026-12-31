import { sliceText } from '../desktop/slice-text.cjs'
import { standaloneNotation } from './translation-integrity.js'

// All matching is local and bounded. A longer passage is only context for a
// partial selection, never represented as a translation of one of its words.
export const normalize = (text) =>
  text
    .normalize('NFC')
    .replace(/[\u00ad\u200b]/g, '')
    .replace(/\s+/gu, ' ')
    .trim()
export const keyOf = (text) => (/^[A-Z\d-]{2,}$/.test(text) ? text : text.toLowerCase())
export function classify(text) {
  const t = normalize(text)
  if (!t) return 'empty'
  if (t.length > 4000) return 'long'
  if (standaloneNotation(t)) return 'formula'
  if (/^(?=.*[A-Z])[A-Z\d][A-Z\d/.-]{1,17}s?$/.test(t)) return 'abbr'
  if (/^[A-Za-zÀ-ž]+(?:[-’'][A-Za-zÀ-ž]+)*$/.test(t) || /^[一-龥]{1,4}$/.test(t)) return 'word'
  if (t.length > 300 || /[.!?。！？][”’"]?\s+\p{Lu}|[。！？].+/u.test(t) || /\n\s*\n/.test(text.trim()))
    return 'passage'
  if (t.length > 65 || /[.,!?，。！？；;:]$/.test(t) || t.split(' ').length > 7 || /[一-龥]{14}/.test(t))
    return 'sentence'
  return 'phrase'
}
export function sourceFor(text, selection, page, all, tr) {
  const query = keyOf(normalize(text))
  const y = selection?.rects?.[0]?.y
  const literal = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = new RegExp(
    (/^[a-z0-9]/i.test(query) ? '(?<![a-z0-9])' : '') +
      literal +
      (/[a-z0-9]$/i.test(query) ? '(?![a-z0-9])' : ''),
    'iu',
  )
  const candidates = all.filter((b) => b.page === page && match.test(normalize(b.text)))
  candidates.sort(
    (a, b) =>
      Number(normalize(b.text) === text) - Number(normalize(a.text) === text) ||
      (y == null ? 0 : Math.abs(a.y - y) - Math.abs(b.y - y)),
  )
  const b = candidates[0]
  const rects = selection?.rects?.slice(0, 64)
  const translated = b && tr(b)
  const exact = b && normalize(b.text) === normalize(text)
  const info = {
    page,
    y: y ?? b?.y ?? 0,
    rects,
    ...(selection?.pageBreaks?.length && {
      sourcePages: selection.sourcePages,
      pageBreaks: selection.pageBreaks,
    }),
    ...(b?.ocrActive && !rects?.length && { ocrActive: true }),
    // A retry carries a log entry. Its mere presence is not a PDF selection.
    found: !!(b || (selection && selection.found !== false && !selection.noSource)),
    source: selection?.text || b?.text || '',
  }
  if (b) {
    const body = normalize(b.text)
    const from = Math.max(0, Math.min(body.length - 400, body.search(match) - 110))
    info.context =
      (from ? '…' : '') + sliceText(body, from, from + 400) + (from + 400 < body.length ? '…' : '')
    if (translated && translated !== b.text) {
      if (exact) info.exact = translated
      else info.parallel = translated.length > 600 ? sliceText(translated, 0, 599) + '…' : translated
    }
  } else if (selection?.before || selection?.after) {
    info.context = sliceText(selection.before + text + selection.after, 0, 400)
  }
  return info
}
export function suggest(page) {
  const counts = new Map()
  const source = page?.body?.slice(0, 20000) || ''
  for (const term of source.match(/\b(?:[A-Z]{2,9}|[a-zA-Z]{8,20})\b/g) || []) {
    const key = keyOf(term)
    if (
      !/^[A-Z]{2,9}$/.test(term) &&
      /^(?:different|throughout|searched|following|original|paragraph|available|abstract|included|described|supplementary|otherwise|appendix|something|references|copyright|including|therefore|university|received|corresponding)$/i.test(
        key,
      )
    )
      continue
    if (!counts.has(key)) counts.set(key, { text: term, n: 0 })
    counts.get(key).n++
  }
  return [...counts.values()]
    .sort((a, b) => b.n - a.n || b.text.length - a.text.length)
    .slice(0, 4)
    .map((x) => x.text)
}
export function readLog(record) {
  if (!record) return []
  if (!Array.isArray(record.entries)) return null
  const seen = new Set()
  for (const e of record.entries) {
    if (
      !e ||
      typeof e.id !== 'string' ||
      seen.has(e.id) ||
      typeof e.text !== 'string' ||
      e.text.length > 4000 ||
      !Number.isInteger(e.page) ||
      e.page < 1 ||
      ['answer', 'context', 'parallel', 'source', 'explanation', 'from', 'phonetic', 'head', 'kind'].some(
        (k) => e[k] != null && typeof e[k] !== 'string',
      ) ||
      (e.rects &&
        (!Array.isArray(e.rects) ||
          e.rects.some((r) => !r || !['page', 'x', 'y', 'w', 'h'].every((k) => Number.isFinite(r[k])))))
    )
      return null
    seen.add(e.id)
  }
  return record.entries
}
export function retain(entries) {
  let rest = 0
  return entries.filter((r) => r.star || ++rest <= 80)
}
export { answerText, markdown } from '../desktop/lens-markdown.cjs'
