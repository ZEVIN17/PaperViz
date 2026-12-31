import { integrityIssue, leadingZero, responseIssue, standaloneNotation } from './translation-integrity.js'
// Keep math, row labels and textual units anchored to their source block.
export function numericTokens(text) {
  return (leadingZero(text).match(/[-+−]?\d+(?:[.,]\d+)*(?:[%‰])?/g) || []).join('|')
}
// Page references can change writing systems. Check the actual value and
// its role before restoring the source's digit convention. All other numbers
// still have to pass the original, exact numeric-token check.
const low =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
    ' ',
  )
const units =
  'zero first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth'.split(
    ' ',
  )
const decades = 'zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
const han = '零一二三四五六七八九'
const words = new Map()
const english = [],
  chinese = []
for (let i = 0; i <= 99; i++) {
  const t = Math.floor(i / 10),
    u = i % 10
  const cardinal = i < 20 ? low[i] : decades[t] + (u ? '-' + low[u] : '')
  const ordinal =
    i === 0
      ? 'zeroth'
      : i < 20
        ? units[i]
        : u
          ? decades[t] + '-' + units[u]
          : decades[t].slice(0, -1) + 'ieth'
  const glyphs = i < 10 ? han[i] : (t === 1 ? '' : han[t]) + '十' + (u ? han[u] : '')
  for (const form of [cardinal, ordinal, glyphs]) words.set(form, i)
  english.push({ cardinal, ordinal })
  chinese.push(glyphs)
}
const numberWord = english
  .map((x) => x.cardinal)
  .reverse()
  .join('|')
  .replaceAll('-', '[- ]')
const ordinalWord = english
  .map((x) => x.ordinal)
  .reverse()
  .join('|')
  .replaceAll('-', '[- ]')
const pageRef = new RegExp(
  '\\b(?:page(?: number)?\\s+|p\\.\\s*)(\\d{1,6}|' +
    numberWord +
    ')\\b(?![ -](?:hundred|thousand)\\b)|\\b(' +
    ordinalWord +
    '|\\d{1,6}(?:st|nd|rd|th))\\s+page\\b|第\\s*(\\d{1,6}|[零一二三四五六七八九十]{1,3})\\s*[页頁]',
  'giu',
)
function references(text) {
  if (!/page\b|\bp\.|第/iu.test(text)) return []
  const refs = []
  for (const m of text.matchAll(pageRef)) {
    const raw = m[1] || m[2] || m[3]
    const digits = raw.match(/^\d+/)?.[0]
    const value = digits ? Number(digits) : words.get(raw.toLowerCase().replace(' ', '-'))
    if (value === undefined) continue
    refs.push({
      start: m.index,
      end: m.index + m[0].length,
      endGlyph: m[0].at(-1),
      digits,
      value,
      zh: !!m[3],
      ordinal: !!m[2],
    })
  }
  return refs
}
// Strict comparison for offline audits only. Never replace the provider's
// saved wording with the normalized result.
export function checkPassage(source, translated) {
  const unusable = responseIssue(source, translated)
  if (unusable) return { issue: unusable }
  const expected = references(source),
    actual = references(translated)
  if (expected.length !== actual.length) return { issue: 'page' }
  let output = translated
  for (let i = actual.length - 1; i >= 0; i--) {
    const a = expected[i],
      b = actual[i]
    if (a.value !== b.value) return { issue: 'page' }
    if (!!a.digits === !!b.digits) continue
    const replacement = a.digits
      ? b.zh
        ? '第' + a.digits + b.endGlyph
        : b.ordinal
          ? a.digits + english[a.value].ordinal.slice(-2) + ' page'
          : 'page ' + a.digits
      : b.zh
        ? '第' + chinese[a.value] + b.endGlyph
        : b.ordinal
          ? english[a.value].ordinal + ' page'
          : 'page ' + english[a.value].cardinal
    output = output.slice(0, b.start) + replacement + output.slice(b.end)
  }
  if (numericTokens(source) !== numericTokens(output)) return { issue: 'number' }
  const issue = integrityIssue(source, output)
  return issue ? { issue } : { text: output }
}
export function verifiedPassage(source, translated) {
  return checkPassage(source, translated).text ?? null
}
// A PDF may split one display equation into a dozen blocks, including
// underbraces and limits. Keep the original glyphs. The normalized string
// below is a recognition aid only, never saved or sent to a provider.
export function verbatim(text) {
  // Plain Latin prose with no operators, grouping or mathematical glyphs.
  // Preserve the special arg min / arg max forms, including padded spaces.
  if (/^(?!arg)[a-zA-Z][a-zA-Z0-9 .,;:'"!?]*$/.test(text)) return false
  if (standaloneNotation(text)) return true
  const s = text.trim()
  if (/^(?:arg\s*(?:min|max)|[|{\[]\s*\{?[a-zA-Z]\s*\}?|\+\s*[A-Z][a-z])$/u.test(s)) return true
  if (s.length > 180 || !/[≜∼∪∩∣ðÞ¼]|[\p{L}\d]\(|^\(\p{L}$|^\(.+\)\s*=/u.test(s)) return false
  if (/[ðÞ¼]/u.test(s) && !/(?:ð.*Þ|[a-zA-Z]¼\d)/u.test(s)) return false
  const parts = s.replace(/[ðÞ¼þ½]/gu, ' ').match(/\p{L}+/gu) || []
  return parts.every((w) =>
    /^(?:[a-zA-Zℓ]|\p{Script=Greek}+|[A-Z]{2,5}|[A-Z][a-z]{1,2}|[a-z][ijtkn]|[ijk][a-z]|arg|max|min|[a-z]opt|prior|exp|log|ln|sin|cos|tan)$/u.test(
      w,
    ),
  )
}

function formulaPieces(items) {
  const fixed = new Set()
  const known = new Map()
  for (const b of items) {
    const text = b.text
    let keep = text.length <= 16 ? known.get(text) : undefined
    if (keep === undefined) {
      keep = verbatim(text)
      if (text.length <= 16 && known.size < 256) known.set(text, keep)
    }
    if (keep) fixed.add(b)
  }
  // A detached variable beside a displayed equation can be a subscript.
  // Never infer this for an isolated label, OCR, or prose on a nearby page.
  const anchors = new Map()
  for (const b of fixed) {
    if (!/[=≜∈ðÞ¼∼∑∫]/u.test(b.text) || b.ocrActive) continue
    if (!anchors.has(b.page)) anchors.set(b.page, [])
    anchors.get(b.page).push(b)
  }
  for (const b of items) {
    if (b.ocrActive || !/^(?:[a-zA-Z]|[A-Z][A-Zn]|[a-z]t)$/.test(b.text) || /^(?:at|it)$/i.test(b.text))
      continue
    if (
      anchors.get(b.page)?.some((a) => Math.abs(a.x - b.x) < 0.12 && Math.abs(a.bottom - b.bottom) < 0.024)
    )
      fixed.add(b)
  }
  return fixed
}
export function segments(items, maxChars = 2400) {
  let current, currentPage
  let groups = [],
    length = 0
  for (const block of items) {
    const size = block.text.length
    if (!current || length + size > maxChars || current.length >= 14 || currentPage !== block.page) {
      currentPage = block.page
      current = []
      groups.push(current)
      length = 0
    }
    current.push(block)
    length += size
  }
  return groups
}
// Require a stable publication mark in an isolated page margin. A recurring
// phrase, row label or figure caption is insufficient evidence. Exact geometry
// includes the page size and line height, plus any supplied font/style fields.
function repeatedImprints(items, getPriority) {
  if (!items.some((b) => b.bottom <= 0.07 || b.y >= 0.925)) return new Map()
  const pages = new Map()
  for (const b of items) {
    if (!Number.isInteger(b.page) || b.page < 1) continue
    if (!pages.has(b.page)) pages.set(b.page, [])
    pages.get(b.page).push(b)
  }
  const copies = new Map()
  if (pages.size < 3) return copies
  const slots = new Map()
  const signature = (b) =>
    Object.keys(b)
      .sort()
      .filter((k) => k !== 'page' && k !== 'key')
      .map((k) => [k, b[k]])
  for (const blocks of pages.values()) {
    if (!blocks.some((b) => b.y >= 0.09 && b.bottom <= 0.91)) continue
    const margin = blocks.filter((b) => {
      const { x, y, bottom, pageWidth, pageHeight, text } = b
      return (
        [x, y, bottom, pageWidth, pageHeight].every(Number.isFinite) &&
        pageWidth > 0 &&
        pageHeight > 0 &&
        x >= 0 &&
        x < 1 &&
        y >= 0 &&
        bottom <= 1 &&
        bottom > y &&
        bottom - y <= 0.022 &&
        (bottom <= 0.07 || y >= 0.925) &&
        text.length >= 5 &&
        text.length <= 80 &&
        /^[\p{L}\p{N} .,·:©/–-]+$/u.test(text)
      )
    })
    if (margin.length > 6) continue
    const mastheads = margin.filter(
      (b) =>
        b.bottom <= 0.07 &&
        (/^(?:\p{Lu} ){3,}\p{Lu} \/ \p{Lu}/u.test(b.text) ||
          /^(?:Journal of |Transactions on |Proceedings of |International Journal of )\p{L}/iu.test(
            b.text,
          )),
    )
    for (const b of margin) {
      const top = b.bottom <= 0.07
      if (top) {
        if (mastheads.length !== 1) continue
        if (
          b !== mastheads[0] &&
          !(
            b.bottom === mastheads[0].bottom &&
            /^(?:VOL(?:UME)?|ISSUE|NO|EDITION|[A-Z]+ (?:NOTE|REPORT|SERIES))\.? [0-9]{1,5}$/.test(b.text)
          )
        )
          continue
      } else if (!/(?:^© |^Copyright |\bCC(?:0| BY(?:-[A-Z]+)*)\b)/iu.test(b.text)) continue
      // Disallow ambiguous same-line repeats and body lines intruding into the margin.
      if (
        blocks.some(
          (r) =>
            r !== b &&
            (r.text === b.text ||
              ((top ? r.y < b.bottom + 0.014 : r.bottom > b.y - 0.014) &&
                (r.bottom !== b.bottom || Math.abs(r.x - b.x) < 0.12))),
        )
      )
        continue
      const slot = JSON.stringify([
        signature(b),
        top && b !== mastheads[0] ? signature(mastheads[0]) : null,
      ])
      if (!slots.has(slot)) slots.set(slot, [])
      slots.get(slot).push(b)
    }
  }
  if (!slots.size) return copies
  const priority = getPriority?.()
  const page = typeof priority === 'number' ? priority : priority?.page
  for (const blocks of slots.values()) {
    // Only identical, consecutive copies within the same invocation. Each
    // occurrence is saved against its own source key in the successful batch.
    if (blocks.length !== pages.size || new Set(blocks.map((b) => b.page)).size !== blocks.length) continue
    blocks.sort((a, b) => a.page - b.page)
    if (blocks.at(-1).page - blocks[0].page + 1 !== blocks.length) continue
    const lead = blocks.find((b) => b.page === page) || blocks[0]
    copies.set(
      lead,
      blocks.filter((b) => b !== lead),
    )
  }
  return copies
}
function batchText(group) {
  return group.length === 1
    ? group[0].text
    : group.map((b, i) => '⟦PV' + (i + 1) + '⟧ ' + b.text).join('\n')
}

function planRequests(mutable, copies, maxChars) {
  const groups = segments(mutable, maxChars)
  if (!copies.size) return groups
  // Removing a header can shift the next 14-block boundary. Preserve every
  // existing reusable batch verbatim before trimming single-use groups.
  const first = new Map(),
    protectedBlocks = new Set()
  for (const group of groups) {
    const value = batchText(group)
    if (!first.has(value)) first.set(value, group)
    else {
      for (const b of first.get(value)) protectedBlocks.add(b)
      for (const b of group) protectedBlocks.add(b)
    }
  }
  const skipped = new Set()
  for (const [lead, rest] of copies) {
    const eligible = rest.filter((b) => !protectedBlocks.has(b))
    copies.set(lead, eligible)
    for (const b of eligible) skipped.add(b)
  }
  const keep = (b) => !skipped.has(b)
  if (!protectedBlocks.size) return segments(mutable.filter(keep), maxChars)
  return groups.map((group) => group.filter(keep)).filter((group) => group.length)
}

export async function translateBlocks(
  items,
  { query, write, active: live, priority, concurrency = 1, schedule, probe, onIssue, maxBatchChars },
) {
  let failed = false,
    confirmed = false
  const active = () => !failed && live()
  const copies = repeatedImprints(items, priority)
  // An exact, job-scoped request replay requires identical full context,
  // including paragraph delimiters. Never reuse a substring or a response
  // from another document, glossary, language, model, or cancelled job.
  const accepted = new Map()
  const inFlight = new Map()
  async function batch(group) {
    if (!active() || !group.length) return
    const payload = batchText(group)
    // Concurrent identical groups must wait for validation. A malformed
    // envelope cannot become a cached reply for the rest of the paper.
    while (inFlight.has(payload)) {
      await inFlight.get(payload)
      if (!active()) return
    }
    let result = accepted.get(payload)
    if (result === undefined) {
      const pending = query(payload)
      inFlight.set(payload, pending)
      try {
        result = await pending
      } finally {
        inFlight.delete(payload)
      }
    }
    if (!active()) return
    const value = typeof result === 'string' ? result.trim() : ''
    const labels = [...value.matchAll(/⟦PV(\d+)⟧/g)]
    const numbered = group.length > 1
    // Partial recovery requires an intact, ordered envelope. A missing,
    // duplicated or shuffled delimiter makes all positions ambiguous.
    const aligned = numbered
      ? labels.length === group.length &&
        labels[0].index === 0 &&
        labels.every((m, i) => m[1] === String(i + 1))
      : labels.length === 0
    let cause = 'marker'
    if (aligned) {
      const entries = [],
        retry = []
      for (const [i, b] of group.entries()) {
        let raw = numbered
          ? value.slice(labels[i].index + labels[i][0].length, labels[i + 1]?.index).trim()
          : value
        // Some adapters return a literal backslash-n instead of the separator
        // before a valid next tag. Preserve literal escapes in source material.
        if (labels[i + 1] && !b.text.includes('\\n')) raw = raw.replace(/\\n$/u, '').trimEnd()
        // Extraction and translation can represent the same quantity in
        // different ways. Only retry absent or unusable translations here.
        const issue = responseIssue(b.text, raw)
        if (issue) {
          cause = issue
          retry.push(b)
          continue
        }
        entries.push([b.key, raw])
        for (const duplicate of copies.get(b) || []) entries.push([duplicate.key, raw])
      }
      if (!retry.length) {
        if (accepted.size < 256) accepted.set(payload, result)
        // Consecutive identical pages (slides, running headings) can
        // share a transaction after every passage passes validation.
        // Keep the original keys for both source and OCR version checks.
        if (remaining && groups[cursor]) {
          const values = new Map(entries)
          for (const other of takeRepeats(group, value.length)) {
            for (const [i, b] of other.entries()) {
              const raw = values.get(group[i].key)
              entries.push([b.key, raw])
              for (const copy of copies.get(b) || []) entries.push([copy.key, raw])
            }
          }
        }
      }
      if (entries.length) {
        await write(Object.fromEntries(entries))
        confirmed = true
        if (retry.length && active()) await batch(retry)
        return
      }
    }
    if (group.length === 1) {
      if (onIssue) {
        const b = group[0]
        // A repeated imprint has one request, but each occurrence keeps
        // its own source anchor. Never persist a rejected model response.
        return onIssue(
          [b, ...(copies.get(b) || [])].map(({ key, page, text }) => ({
            key,
            page,
            source: text,
            issue: cause,
          })),
        )
      }
      throw Error('No usable translation · 未收到可用译文 · p. ' + group[0].page)
    }
    const mid = Math.ceil(group.length / 2)
    await batch(group.slice(0, mid))
    await batch(group.slice(mid))
  }
  const fixed = [],
    mutable = []
  const notation = formulaPieces(items)
  for (const b of items) (notation.has(b) ? fixed : mutable).push(b)
  if (fixed.length && active()) await write(Object.fromEntries(fixed.map((b) => [b.key, b.text])))
  // Reconsider the reading position *between* requests. An in-flight
  // request is never discarded or repeated solely because the reader moved.
  const groups = planRequests(mutable, copies, maxBatchChars)
  const width = Math.min(groups.length, Math.max(1, Math.min(8, Number(concurrency) || 1)))
  const byPage = new Map()
  for (const group of groups) {
    const page = group[0].page
    if (!byPage.has(page)) byPage.set(page, new Set())
    byPage.get(page).add(group)
  }
  // Priority pages retain reading order. Start long background requests
  // early so a single dense page is less likely to hold up the last wave.
  if (width > 1) {
    const lengths = new Map(groups.map((g) => [g, g.reduce((n, b) => n + b.text.length, 0)]))
    groups.sort((a, b) => lengths.get(b) - lengths.get(a))
  }
  let cursor = 0,
    remaining = groups.length
  function take(group) {
    const bucket = byPage.get(group[0].page)
    bucket.delete(group)
    if (!bucket.size) byPage.delete(group[0].page)
  }
  function* takeRepeats(group, length) {
    const max = Math.min(32, Math.floor(65536 / length))
    for (let i = 1; remaining && i < max; i++) {
      const other = groups[cursor]
      if (!other || other.length !== group.length || other.some((b, j) => b.text !== group[j].text)) break
      cursor++
      if (!byPage.get(other[0].page)?.has(other)) continue
      take(other)
      remaining--
      yield other
    }
  }
  async function next() {
    if (!byPage.size || !active()) return
    const location = priority?.()
    const current = typeof location === 'number' ? location : location?.page
    const page = byPage.get(current)
    let group
    if (page) {
      for (const candidate of page) {
        group ??= candidate
        if (!Number.isFinite(location?.offset)) break
        if (candidate.some((b) => b.bottom >= location.offset)) {
          group = candidate
          break
        }
      }
    } else {
      do group = groups[cursor++]
      while (!byPage.get(group[0].page)?.has(group))
    }
    take(group)
    try {
      await batch(group)
    } catch (e) {
      failed = true
      throw e
    }
  }
  // Acquire a shared slot before choosing a page. A reader can scroll or
  // cancel while another paper occupies all available slots.
  function step() {
    remaining--
    return schedule ? schedule(next) : next()
  }
  if (probe && width > 1) {
    while (remaining && active() && !confirmed) await step()
  }
  async function worker() {
    while (remaining && active()) await step()
  }
  await Promise.all(Array.from({ length: width }, worker))
}
