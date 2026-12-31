// Explicit "Related pages" scope. Nothing here touches a provider, the library
// or another paper. Table reflow retains the full page including its header.
import { tablePage, tableLookup } from './table-evidence.js'
import { tags, classify } from './vision-index.js'

const stop = new Set(
  (
    'a an and any are as at be been both by can cite could did do does each explain for from give has have ' +
    'how if in into is it its me of on or page pages paper please report show shows summarize tell than ' +
    'that the their these they this those to us was were what when where which who why with would figure fig ' +
    'table according article author authors number compare between using used based answer'
  ).split(' '),
)
const concepts = [
  ['消融', 'ablation'],
  ['实验', 'experiment'],
  ['数据集', 'dataset'],
  ['基线', 'baseline'],
  ['模型', 'model'],
  ['架构', 'architecture'],
  ['局限', 'limitation'],
  ['方法', 'method'],
  ['贡献', 'contribution'],
  ['结果', 'result'],
  ['推导', 'equation'],
  ['公式', 'equation'],
  ['精度', 'accuracy'],
  ['准确率', 'accuracy'],
  ['预训练', 'pre-training'],
  ['微调', 'fine-tuning'],
  ['参数', 'parameter'],
  ['样本', 'sample'],
  ['显著', 'significant'],
  ['损失', 'loss'],
]
const normalized = (s) => s.normalize('NFKC').toLowerCase()
const cache = new WeakMap()

function terms(q) {
  const result = new Set()
  for (const [zh, en] of concepts) if (q.includes(zh)) result.add(en)
  for (const word of q.match(/[a-z][a-z0-9-]+|[\u3400-\u9fff]{2,}/gu) || []) {
    if (result.size >= 24) break
    if (stop.has(word)) continue
    if (/[a-z]/.test(word)) result.add(word)
    else for (let i = 1; i < word.length && result.size < 24; i++) result.add(word.slice(i - 1, i + 1))
  }
  return [...result]
}

function pageData(p, withTags) {
  let record = cache.get(p)
  if (!record || record.body !== p.body) {
    record = { body: p.body, search: normalized(p.body) }
    cache.set(p, record)
  }
  if (withTags && !record.tags) {
    record.tags = tags(record.search)
    record.labels = new Set()
    for (const line of p.body.split('\n')) {
      // Only lines headed by a figure/table/reference, or ending in an
      // equation number, can identify a source. Mentions still use all text.
      if (!/^\s*(?:fig|table|图|表|\[)|[)）]\s*$/i.test(line)) continue
      const label = classify({ text: line, x: 0.5 })?.tag
      if (label) record.labels.add(label)
    }
  }
  return record
}
function hits(text, term) {
  let at = 0,
    n = 0
  const english = /^[a-z]/.test(term)
  while (n < 4 && (at = text.indexOf(term, at)) !== -1) {
    const left = at - 1
    at += term.length
    if (
      !english ||
      (!/[a-z0-9]/.test(text[left] || '') &&
        (!/[a-z0-9]/.test(text[at] || '') || (text[at] === 's' && !/[a-z]/.test(text[at + 1] || ''))))
    )
      n++
  }
  return n
}

// While the reader types, most words do not change. Retain only counts for
// the current draft, never page excerpts or complete questions. If any page
// is replaced or edited, discard the entire set before using its statistics.
const lastTerms = new WeakMap()
function scoreTerms(pages, rows, words) {
  const prior = lastTerms.get(pages)
  const reuse =
    prior && prior.sources.length === rows.length && rows.every(({ data }, i) => prior.sources[i] === data)
  const scores = new Map()
  for (const word of words) {
    let term = reuse && prior.scores.get(word)
    if (!term) {
      const counts = new Uint8Array(rows.length)
      let found = 0
      for (let i = 0; i < rows.length; i++) {
        counts[i] = hits(rows[i].data.search, word)
        if (counts[i]) found++
      }
      const weight = Math.log(1 + (rows.length - found + 0.5) / (found + 0.5))
      term = { counts, weight, found }
    }
    scores.set(word, term)
    if (!term.found) continue
    for (let i = 0; i < rows.length; i++) {
      const count = term.counts[i]
      if (count) rows[i].score += (term.weight * (2 * count)) / (count + 1)
    }
  }
  if (words.length && rows.length <= 50000) {
    lastTerms.set(pages, { sources: reuse ? prior.sources : rows.map((r) => r.data), scores })
  } else lastTerms.delete(pages)
}

// A page list can mix discrete destinations and spans. Do not mistake
// a decimal probability ("p. 0.05") for an instruction to send page zero.
const pageSequence = String.raw`\d+(?:\s*(?:,(?:\s*and)?|and|to|[-–—、和及与到至])\s*第?\d+){0,32}`
const locations = new RegExp(
  String.raw`\b(?:pages?|pp?\.?)\s*(${pageSequence})\b(?!\.\d)|(?<![\d.])第?(${pageSequence})\s*页`,
  'giu',
)
function requestedPages(q, length) {
  const result = new Set()
  for (const match of q.matchAll(locations)) {
    const list = match[1] || match[2]
    let previous,
      edge = 0
    for (const token of list.matchAll(/\d+/g)) {
      const n = Number(token[0])
      result.add(n)
      if (previous !== undefined && /to|[-–—到至]/.test(list.slice(edge, token.index))) {
        // The UI can supply at most three pages. Retain one extra to mark
        // truncation without expanding an arbitrarily long range.
        const first = Math.min(previous, n)
        const stop = Math.min(Math.max(previous, n) - 1, length, first + 4)
        if (first < length) for (let page = first + 1; page <= stop; page++) result.add(page)
      }
      previous = n
      edge = token.index + token[0].length
    }
  }
  return result
}

export function selectEvidence(pages, question, page = 1) {
  const q = normalized(String(question || '').slice(0, 4096))
  const explicit = requestedPages(q, pages.length)
  const targets = explicit.size ? new Set() : tags(q)
  const words = explicit.size ? [] : terms(q)
  const needsIndex = words.length > 0 || targets.size > 0
  let partial = explicit.size > 3
  const rows = []
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i],
      num = i + 1
    if (typeof p?.body !== 'string' || !p.body.trim() || (p.num != null && p.num !== num)) {
      partial = true
      continue
    }
    if (explicit.size && !explicit.has(num)) continue
    const data = needsIndex ? pageData(p, targets.size > 0) : p
    let score = 0
    for (const label of targets) {
      if (data.labels.has(label)) score += 24
      else if (data.tags.has(label)) score += 10
    }
    rows.push({ num, data, score })
  }
  const requestedTable = tableLookup(q, targets)
  if (explicit.size || requestedTable) lastTerms.delete(pages)
  if (requestedTable) {
    const found = rows.filter((r) => r.data.labels.has(requestedTable))
    if (found.length === 1) {
      const { num } = found[0]
      const aligned = tablePage(pages[num - 1], requestedTable)
      if (aligned)
        return { context: '[p. ' + num + '] ' + aligned, pages: [num], partial, tableAligned: true }
    }
  }
  if (explicit.size) partial ||= rows.length < explicit.size
  else {
    scoreTerms(pages, rows, words)
    if (
      /(?:\boverview\b|\bcontributions?\b|\bsummarize\b|概述|概括|贡献|总结)/.test(q) &&
      rows[0]?.num === 1
    )
      rows[0].score += 3
    const here = rows.find((r) => r.num === page)
    if (here && /\b(?:here|this (?:page|passage|section|example))\b|这里|此处|这段|本页/.test(q))
      here.score += 4
    rows.sort(
      (a, b) => b.score - a.score || Math.abs(a.num - page) - Math.abs(b.num - page) || a.num - b.num,
    )
  }
  const top = rows[0]?.score || 0
  const chosen = explicit.size
    ? rows.slice(0, 3)
    : top > 0
      ? rows.slice(0, 3).filter((row) => row.score >= top * 0.34)
      : rows.filter((row) => row.num === page)
  chosen.sort((a, b) => a.num - b.num)
  return {
    context: chosen.map(({ num, data }) => '[p. ' + num + '] ' + data.body).join('\n'),
    pages: chosen.map(({ num }) => num),
    partial,
  }
}
