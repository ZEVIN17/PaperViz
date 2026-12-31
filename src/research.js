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
const letter = (c) => c >= 97 && c <= 122
const alnum = (c) => letter(c) || (c >= 48 && c <= 57)
function endsWord(text, end) {
  const next = text.charCodeAt(end)
  // Include plurals, even an s followed by a digit.
  return !alnum(next) || (next === 115 && !letter(text.charCodeAt(end + 1)))
}
function hits(text, term, english) {
  let at = 0,
    n = 0
  while (n < 4 && (at = text.indexOf(term, at)) !== -1) {
    const left = at - 1
    at += term.length
    if (!english || (!alnum(text.charCodeAt(left)) && endsWord(text, at))) n++
  }
  return n
}

// Every term has at least two characters. Bucket possible word starts by
// that prefix. Store 1-based offsets in the page's normalized text (0 ends
// the list). Hash collisions only add candidates, never count as hits.
const buckets = 512
const bucket = (s, i) => (s.charCodeAt(i) * 31 + s.charCodeAt(i + 1)) & (buckets - 1)
function offsets(text) {
  const chain = new Uint16Array(text.length + buckets)
  let left = false
  for (let i = 0; i < text.length - 1; i++) {
    const c = text.charCodeAt(i)
    if ((c >= 0x3400 && c <= 0x9fff) || (!left && letter(c))) {
      const hash = bucket(text, i)
      chain[buckets + i] = chain[hash]
      chain[hash] = i + 1
    }
    left = alnum(c)
  }
  return chain
}
function indexedHits({ search, chain }, term, hash, english) {
  // Equal-length, non-overlapping matches have the same count from either
  // end. For example, a run of five identical Han characters yields two.
  let n = 0,
    until = search.length
  for (let i = chain[hash] - 1; i >= 0; i = chain[buckets + i] - 1) {
    const end = i + term.length
    if (end > until || !search.startsWith(term, i) || (english && !endsWord(search, end))) continue
    until = i
    if (++n === 4) break
  }
  return n
}

// Keep first questions on the direct path. On edits, build the index in
// batches of at most ~1 MiB. Fall back to the same scan beyond the 8 MiB
// budget or when a page offset would not fit in a Uint16.
function extendIndex(rows, index) {
  const to = Math.min(rows.length, index.next + Math.ceil(rows.length / 4))
  let built = 0
  while (index.next < to && built < 1024 * 1024) {
    const { data } = rows[index.next++]
    if (data.search.length > 65535) continue
    const bytes = 2 * (buckets + data.search.length)
    if (index.bytes + bytes > 8 * 1024 * 1024) {
      index.next = rows.length
      break
    }
    index.bytes += bytes
    if (!data.chain) {
      data.chain = offsets(data.search)
      built += bytes
    }
  }
}

// While the reader types, most words do not change. Retain only counts for
// the current draft, never page excerpts or complete questions. If any page
// is replaced or edited, discard the entire set before using its statistics.
const lastTerms = new WeakMap()
function scoreTerms(pages, rows, words) {
  const prior = lastTerms.get(pages)
  const reuse =
    prior && prior.sources.length === rows.length && rows.every(({ data }, i) => prior.sources[i] === data)
  const index = reuse ? prior.index : { next: 0, bytes: 0 }
  if (reuse && words.length) extendIndex(rows, index)
  const scores = new Map()
  for (const word of words) {
    let term = reuse && prior.scores.get(word)
    if (!term) {
      const counts = new Uint8Array(rows.length)
      const hash = bucket(word, 0)
      const english = /^[a-z]/.test(word)
      // A hyphenated self-overlap like 'xfoo-foo-foo' and 'foo-foo'
      // can hide a boundary behind an earlier rejected match. Retain
      // the original left-to-right consumption semantics in that case.
      const overlap = word.includes('-' + word[0])
      let found = 0
      for (let i = 0; i < rows.length; i++) {
        const data = rows[i].data
        counts[i] =
          data.chain && !overlap ? indexedHits(data, word, hash, english) : hits(data.search, word, english)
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
    lastTerms.set(pages, { sources: reuse ? prior.sources : rows.map((r) => r.data), scores, index })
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

// A draft can supply at most three pages. Preserve the tie-breaks and
// threshold while avoiding a complete re-sort after each edit.
function best(rows, page) {
  const compare = (a, b) =>
    b.score - a.score || Math.abs(a.num - page) - Math.abs(b.num - page) || a.num - b.num
  const chosen = []
  for (const row of rows) {
    if (!row.score || (chosen.length === 3 && compare(row, chosen[2]) >= 0)) continue
    let i = chosen.length
    while (i && compare(row, chosen[i - 1]) < 0) i--
    chosen.splice(i, 0, row)
    if (chosen.length > 3) chosen.pop()
  }
  if (!chosen.length) return rows.filter((row) => row.num === page)
  return chosen.filter((row) => row.score >= chosen[0].score * 0.34)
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
  }
  const chosen = explicit.size ? rows.slice(0, 3) : best(rows, page)
  chosen.sort((a, b) => a.num - b.num)
  return {
    context: chosen.map(({ num, data }) => '[p. ' + num + '] ' + data.body).join('\n'),
    pages: chosen.map(({ num }) => num),
    partial,
  }
}
