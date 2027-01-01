import { standaloneReading } from '../desktop/measurement.cjs'
import { integrityIssue, leadingZero, responseIssue, standaloneNotation } from './translation-integrity.js'
import { joinedQuote } from './translation-envelope.js'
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

// Keep the original grouping: a nearby unit can disambiguate a label
// such as "Lead". Only an entire independent request can be kept locally.
function measurementsOnly(group) {
  return group.every((b) => !b.ocrActive && standaloneReading(b.text))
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

function visibleGroup(groups, offset) {
  let first
  for (const group of groups) {
    first ??= group
    if (!Number.isFinite(offset)) break
    if (group.some((b) => b.bottom >= offset)) return group
  }
  return first
}

// Groups never cross a page. The priority page owns any repeated imprints,
// so none of its blocks can disappear when later pages finish indexing.
export function firstPageRequest(blocks, offset, maxChars) {
  const fixed = formulaPieces(blocks)
  const groups = segments(
    blocks.filter((b) => !fixed.has(b)),
    maxChars,
  )
  const group = visibleGroup(
    groups.filter((g) => !measurementsOnly(g)),
    offset,
  )
  if (group) return { text: batchText(group), passages: group.length }
}

function passageText(group, value, labels, i) {
  const next = labels[i + 1]
  const raw = value.slice(labels[i].index + labels[i][0].length, next?.index).trim()
  // Some adapters return a literal backslash-n before a valid next tag.
  // Compare and save the same text, preserving escapes from the source.
  return next && !group[i].text.includes('\\n') ? raw.replace(/\\n$/u, '').trimEnd() : raw
}

// A numbered item and a separate lowercase continuation should not
// both contain the same sentence. In observed responses, earlier text
// also moved across intact tags. Split between the two conflicting lines
// so nearby terms and measurements can keep their original context.
function continuationSplit(group, value, labels) {
  for (let i = 0; i < group.length; i++) {
    const source = group[i].text
    const prefix = source.match(/^\d{1,3} /u)?.[0]
    if (!prefix) continue
    const item = passageText(group, value, labels, i)
    if (!item.startsWith(prefix)) continue
    const sentence = item.slice(prefix.length).trim()
    if (sentence.length < 12) continue
    for (const j of [i - 1, i + 1]) {
      const other = group[j]?.text
      if (!other || !/^\p{Ll}/u.test(other)) continue
      const continuation = passageText(group, value, labels, j)
      if (continuation !== sentence && continuation !== item) continue
      if (source.slice(prefix.length).trim().toLowerCase() !== other.trim().toLowerCase())
        return Math.max(i, j)
    }
  }
  return 0
}

function repairEnds(group, conflict) {
  if (!conflict) return [Math.ceil(group.length / 2), group.length]
  // A repeated line can be the last visible sign of an earlier shift.
  // Only after detecting one, separate the other interrupted list items
  // as well. Keep non-conflicting runs together for context.
  const ends = []
  for (let i = 1; i < group.length; i++) {
    if (i === conflict || (/^\d{1,3} .*\p{Ll}$/u.test(group[i - 1].text) && /^\p{Ll}/u.test(group[i].text)))
      ends.push(i)
  }
  return [...ends, group.length]
}

function partition(group, ends) {
  return ends.map((end, i) => group.slice(i ? ends[i - 1] : 0, end))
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

// A batch containing even one globally unique source row cannot recur.
// Count the actual passages before sending anything, including those that
// could later be requested as individual repairs. Only keep references to
// existing strings and skip this pass for small jobs and very large inputs.
function recurringRows(items, limit) {
  if (items.length <= limit || items.length > 32768) return
  const seen = new Set()
  const recurring = new Set()
  for (const { text } of items) {
    if (seen.has(text)) recurring.add(text)
    else seen.add(text)
  }
  return recurring
}
function canRecur(group, recurring) {
  return !recurring || group.every((b) => recurring.has(b.text))
}

// Count distinct complete requests, not pages. Keep both the number
// of inspected groups and the size of the replay index bounded.
function repeatedRequests(groups, limit, recurring) {
  if (groups.length > 2048) return
  let repeats
  const first = new Map()
  for (const group of groups) {
    if (!canRecur(group, recurring)) continue
    const text = batchText(group)
    const prior = first.get(text)
    if (!prior) {
      if (first.size === limit) return
      first.set(text, group)
      continue
    }
    if (prior.length !== group.length || group.some((b, j) => b.text !== prior[j].text)) continue
    repeats ??= new Map()
    const run = repeats.get(prior) ?? { text, groups: new Set([prior]) }
    run.groups.add(group)
    repeats.set(prior, run)
    repeats.set(group, run)
  }
  return repeats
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
  const replayLimit = 256
  const accepted = new Map()
  const inFlight = new Map()
  const reserved = new Set()
  const repairs = []
  // Keep only the successful partition, not a malformed answer. The
  // validated translations still live in the bounded job-local cache.
  const repaired = new Map()
  const pendingParts = new WeakMap()
  const capacity = Math.max(1, Math.min(8, Math.floor(Number(concurrency)) || 1))
  const assembled = new Set()
  function remember(payload, value, composite = false) {
    if (accepted.has(payload)) return
    if (!reserved.delete(payload) && accepted.size + reserved.size >= replayLimit) {
      // Prefer direct answers to extra copies assembled after a repair.
      // A long run of repaired pages must not starve later ordinary ones.
      if (composite || !assembled.size) return
      const oldest = assembled.values().next().value
      assembled.delete(oldest)
      accepted.delete(oldest)
    }
    accepted.set(payload, value)
    if (composite) assembled.add(payload)
  }
  // Retain only a fully committed result for this exact original request.
  // A valid row from a partial answer must never become a translation of
  // the same words in isolation or with different neighboring passages.
  async function fillGaps(payload, group, entries, retry) {
    await write(Object.fromEntries(entries))
    confirmed = true
    if (!active()) return
    const saved = await batch(retry)
    if (!saved || !active()) return
    const rows = new Map([...entries, ...saved])
    const values = group.map((b) => rows.get(b.key))
    // Never interpret provider text as a delimiter or strip a trailing
    // literal escape when converting a single repair back to a marked row.
    if (values.some((v) => !v || /[⟦⟧]|\\n$/u.test(v))) return
    const text = values.map((v, i) => '⟦PV' + (i + 1) + '⟧ ' + v).join('\n')
    const labels = [...text.matchAll(/⟦PV(\d+)⟧/g)]
    if (!continuationSplit(group, text, labels)) remember(payload, text, true)
  }
  async function batch(group, initial = false) {
    if (!active() || !group.length) return
    const payload = batchText(group)
    // A literal source marker can serialize exactly like a different
    // grouping. Exclude it on both sides of every job-local cache lookup.
    const reusable =
      (!initial || canRecur(group, recurring)) && group.every((b) => !/⟦PV\d+⟧/u.test(b.text))
    // Concurrent identical groups must wait for validation. A malformed
    // envelope cannot become a cached reply for the rest of the paper.
    while (inFlight.has(payload)) {
      await inFlight.get(payload)
      if (!active()) return
    }
    let result = reusable ? accepted.get(payload) : undefined
    if (reusable && result === undefined && initial && repaired.has(payload)) {
      const parts = partition(group, repaired.get(payload))
      if (parts.every((part) => accepted.has(batchText(part)))) {
        for (const part of parts) await batch(part)
        return
      }
    }
    if (result === undefined) {
      // An adapter may compact a complete original batch. A split or
      // partial repair always uses the standard passage markers.
      const pending = query(payload, initial ? group.length : 0)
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
    const split = numbered && aligned && continuationSplit(group, value, labels)
    let cause = 'marker'
    if (aligned && !split) {
      const entries = [],
        retry = []
      for (const [i, b] of group.entries()) {
        const raw = numbered ? passageText(group, value, labels, i) : value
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
        if (reusable) remember(payload, result)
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
        if (retry.length && initial && reusable && hasDuplicate(group)) {
          // Keep duplicate workers behind the same repair through both
          // commits. Its strictly smaller request can use this same slot.
          const pending = fillGaps(payload, group, entries, retry)
          inFlight.set(payload, pending)
          try {
            await pending
          } finally {
            inFlight.delete(payload)
          }
          return
        }
        await write(Object.fromEntries(entries))
        confirmed = true
        const parent = pendingParts.get(group)
        if (parent && !retry.length && accepted.has(payload)) {
          if (++parent.saved === parent.ends.length && repaired.size < replayLimit)
            repaired.set(parent.text, parent.ends)
        }
        if (!retry.length) return entries
        if (active()) await batch(retry)
        return
      }
    }
    if (group.length === 1) {
      if (onIssue) {
        const b = group[0]
        // A repeated imprint has one request, but each occurrence keeps
        // its own source anchor. Never persist a rejected model response.
        await onIssue(
          [b, ...(copies.get(b) || [])].map(({ key, page, text }) => ({
            key,
            page,
            source: text,
            issue: cause,
          })),
        )
        return
      }
      throw Error('No usable translation · 未收到可用译文 · p. ' + group[0].page)
    }
    // Discard the entire malformed reply. Split the already merged pair
    // now, keeping the ordinary repair of the other half intact.
    const ends =
      result === joinedQuote && (group.length === 3 || group.length === 4)
        ? [1, 2, group.length]
        : repairEnds(group, split)
    const parts = partition(group, ends)
    if (
      initial &&
      (!aligned || split) &&
      remaining &&
      (capacity === 1 || repeats?.has(group)) &&
      repaired.size < replayLimit &&
      reusable
    ) {
      const parent = { text: payload, ends, saved: 0 }
      for (const part of parts) pendingParts.set(part, parent)
    }
    // Queue siblings separately only after the probe has succeeded. Do not
    // wait for a second slot while still holding the first one.
    if (capacity > 1 && (!probe || confirmed)) {
      repairs.push(...parts.reverse())
      return
    }
    for (const part of parts) await batch(part)
  }
  const fixed = [],
    mutable = []
  const notation = formulaPieces(items)
  for (const b of items) (notation.has(b) ? fixed : mutable).push(b)
  // Reconsider the reading position *between* requests. An in-flight
  // request is never discarded or repeated solely because the reader moved.
  const groups = planRequests(mutable, copies, maxBatchChars).filter((group) => {
    if (!measurementsOnly(group)) return true
    fixed.push(...group)
    return false
  })
  if (fixed.length && active()) await write(Object.fromEntries(fixed.map((b) => [b.key, b.text])))
  const recurring = recurringRows(mutable, replayLimit)
  const width = Math.min(groups.length, capacity)
  const byPage = new Map()
  for (const group of groups) {
    const page = group[0].page
    if (!byPage.has(page)) byPage.set(page, new Set())
    byPage.get(page).add(group)
  }
  let repeats
  // Priority pages retain reading order. Start long background requests
  // early so a single dense page is less likely to hold up the last wave.
  if (width > 1) {
    const lengths = new Map(groups.map((g) => [g, g.reduce((n, b) => n + b.text.length, 0)]))
    groups.sort((a, b) => lengths.get(b) - lengths.get(a))
    repeats = repeatedRequests(groups, replayLimit, recurring)
    // Reserve only for decks that also fit before deduplication. Larger
    // decks could reserve every slot for rejected originals and block
    // reuse of validated repairs. Keep their first-success cache policy.
    if (repeats && groups.length <= replayLimit && mutable.length > replayLimit)
      for (const run of repeats.values()) reserved.add(run.text)
  }
  // A single worker needs no lookahead for scheduling. Build the index
  // only on a partial reply, without changing page priority or commit order.
  // Caching a one-off composite could evict a later reusable repair.
  let serialRepeats
  function hasDuplicate(group) {
    if (capacity !== 1) return repeats?.has(group)
    if (serialRepeats === undefined)
      serialRepeats = repeatedRequests(groups, replayLimit, recurring) ?? null
    return serialRepeats?.has(group)
  }
  let cursor = 0,
    remaining = groups.length
  function take(group) {
    repeats?.get(group)?.groups.delete(group)
    const bucket = byPage.get(group[0].page)
    bucket.delete(group)
    if (!bucket.size) byPage.delete(group[0].page)
  }
  function* takeRepeats(group, length) {
    const max = Math.min(32, Math.floor(65536 / length))
    // Save each validated run immediately, including the initial probe.
    // A reader may have selected a follower while the leader was in flight.
    const run = repeats?.get(group)
    if (run) {
      let count = 1
      for (const other of run.groups) {
        if (count >= max || !remaining) break
        take(other)
        remaining--
        count++
        yield other
      }
      return
    }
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
  // A queued slot can wait behind another paper. Reserve capacity without
  // choosing a page or a repair until the slot is actually available.
  let waiting = 0
  async function next() {
    waiting--
    if (!active() || (!remaining && !repairs.length)) return
    const location = priority?.()
    const current = typeof location === 'number' ? location : location?.page
    const page = byPage.get(current)
    if (repairs.length) {
      const index = repairs.findLastIndex((g) => g[0].page === current)
      if (index >= 0) return batch(repairs.splice(index, 1)[0])
      if (!page) return batch(repairs.pop())
    }
    remaining--
    let group
    if (page) group = visibleGroup(page, location?.offset)
    else {
      while (!byPage.get(groups[cursor][0].page)?.has(groups[cursor])) cursor++
      group = groups[cursor]
      // Leave the cursor at the original run. If an answer spans multiple
      // commits, save its remaining keys before starting more background work.
      if (repeats && inFlight.has(repeats.get(group)?.text)) {
        for (let i = cursor + 1; i < groups.length; i++) {
          const other = groups[i]
          if (!byPage.get(other[0].page)?.has(other) || inFlight.has(repeats.get(other)?.text)) continue
          group = other
          break
        }
      }
      if (group === groups[cursor]) cursor++
    }
    take(group)
    return batch(group, true)
  }
  // Acquire a shared slot before choosing a page. A reader can scroll or
  // cancel while another paper occupies all available slots.
  async function step() {
    waiting++
    try {
      await (schedule ? schedule(next) : next())
    } catch (error) {
      failed = true
      throw error
    }
  }
  if (probe && capacity > 1) {
    while (remaining && active() && !confirmed) await step()
  }
  if (capacity === 1) {
    while (remaining && active()) await step()
    return
  }
  // A malformed last response can create work after every other worker
  // finished. Refill only the available slots, even for a one-page job.
  await new Promise((resolve, reject) => {
    let running = 0
    function fill() {
      while (running < capacity && repairs.length + remaining > waiting && active()) {
        running++
        step().then(() => {
          running--
          fill()
        }, reject)
      }
      if (!running) resolve()
    }
    fill()
  })
}
