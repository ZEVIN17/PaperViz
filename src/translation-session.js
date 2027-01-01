import { contentIssue } from './translation-integrity.js'

// Serialize only changed fields. A failed transaction cannot advance the
// local stamp. Keep the first legacy row for a single exact upgrade check.
export function translationWriter(previous, save, uid) {
  let current = previous?.stamp ?? null
  let last
  function write(changes, active) {
    async function apply() {
      if (active && !active()) return false
      const stamp = uid()
      const result = await save({
        expected: current,
        stamp,
        value: JSON.stringify(changes),
        ...(current === null && previous && { original: JSON.stringify(previous) }),
      })
      current = stamp
      return result ?? true
    }
    const ready = last ? last.then(apply) : apply()
    last = ready.catch(() => {})
    return ready
  }
  return { write, idle: () => last }
}

// Imports from earlier versions may lack source keys. Keep valid legacy
// strings while excluding placeholders and malformed values from coverage.
function savedText(text, source) {
  const issue = contentIssue(text)
  if (!issue) return text
  // Some PDF fonts encode standalone glyphs as control characters. They
  // were copied locally, never translated. Require an exact source match
  // so an empty model reply to real text can never count as progress.
  if (issue === 'content' && typeof text === 'string' && text === source && text.trim()) return text
}

// Keep immutable snapshots by page. A single response copies only the page
// buckets it touches, even when the document contains thousands of keys.
export function editionIndex(record) {
  const index = {}
  // Most keys already occur in items. Visit the remaining standalone
  // marks and OCR keys without allocating a union of the entire edition.
  const { items, high, variants } = record || {}
  for (const source of [items, high, variants]) {
    if (!source) continue
    for (const key of Object.keys(source)) {
      if (source !== items && items && Object.hasOwn(items, key)) continue
      if (source === variants && high && Object.hasOwn(high, key)) continue
      const match = /^(?:zh|en)-(\d+)-\d+$/.exec(key)
      if (!match) continue
      const page = (index[match[1]] ??= {})
      page[key] = {
        source: record.sources?.[key],
        text: savedText(record.items?.[key], record.sources?.[key]),
        high: record.high?.[key],
        variants: Array.isArray(record.variants?.[key])
          ? record.variants[key].map((row) =>
              row?.text === undefined ? row : { ...row, text: savedText(row.text, row.source) },
            )
          : undefined,
      }
    }
  }
  return index
}

export function withEdition(previous, delta, variants) {
  const next = { ...previous }
  for (const key of Object.keys(delta.items || delta.high)) {
    const page = key.split('-')[1]
    if (next[page] === previous[page]) next[page] = { ...previous[page] }
    const old = previous[page]?.[key]
    const row = { source: old?.source, text: old?.text, high: old?.high, variants: old?.variants }
    if (variants?.[key]) row.variants = variants[key]
    else if (delta.items) {
      row.text = delta.items[key]
      row.source = delta.sources[key]
    } else row.high = delta.high[key]
    next[page][key] = row
  }
  return next
}

// The OCR transaction UUID changes on every switch. Match a mark to
// its source layer and exact text, not to the current transaction.
export function matchesTranslation(mark, block) {
  return (
    !!block &&
    mark.translationKey === block.key &&
    !!mark.ocrActive === !!block.ocrActive &&
    (!mark.source || mark.source === block.text)
  )
}

// A linked flag means "consult the marks record", not "show a highlight".
// That way erasing or undoing a mark only has one durable source of truth.
// Retain legacy standalone highlights that have no associated mark.
export function translationHighlights(high, marks, blocks) {
  const active = {}
  for (const key in high) if (high[key] === true && Object.hasOwn(high, key)) active[key] = true
  for (const mark of marks) {
    if (mark.translationKey && matchesTranslation(mark, blocks.get(mark.translationKey)))
      active[mark.translationKey] = 'linked'
  }
  return active
}

export function editionAt(index, block) {
  const row = index[block.page]?.[block.key]
  if (!row) return
  if (block.ocrActive) {
    const v = Array.isArray(row.variants) && row.variants.find((item) => item?.source === block.text)
    if (v?.text || row.source !== block.text) return v || undefined
    return { ...v, text: row.text }
  }
  if (row.source === undefined || row.source === block.text) return row
}

// Keep a sheet's layout stable while translations arrive on other pages.
export function editionProjection(indexed, companion) {
  // The reader creates a new projection for each immutable page index.
  // Keep its traversal order and page state together across incoming edits.
  const cache = Array.from(indexed, ([page, blocks]) => ({ page, blocks, view: undefined }))
  let previous = {}
  return (index) => {
    const pages = new Map()
    let count = 0
    let kept = 0
    let done = 0
    let total = 0
    let marksChanged = false
    for (const entry of cache) {
      const { page, blocks } = entry
      let view = entry.view
      if (!view || view.bucket !== index[page]) {
        const prior = view?.high
        // Use the original character count, independent of the target language.
        // Cache code point lengths across edits to the same immutable page.
        entry.sizes ??= blocks.map(({ text }) =>
          /[\uD800-\uDBFF]/.test(text) ? Array.from(text).length : text.length,
        )
        view = { bucket: index[page], count: 0, values: [], kept: 0, done: 0, total: 0 }
        for (const block of blocks) {
          const row = editionAt(index, block)
          const value = companion && !block.ocrActive ? companion(block.text) : row?.text
          const size = entry.sizes[view.values.length]
          view.values.push(value)
          if (value) view.count++
          // A copied equation is complete for layout, but it contributes
          // no translated text. Unresolved passages still count as work.
          if (value && value === block.text) view.kept++
          else {
            view.total += size
            if (value) view.done += size
          }
          if (row?.high) (view.high ??= {})[block.key] = row.high
        }
        if ((prior || view.high) && !marksChanged) {
          const oldKeys = Object.keys(prior || {})
          marksChanged =
            oldKeys.length !== Object.keys(view.high || {}).length ||
            oldKeys.some((key) => prior[key] !== view.high[key])
        }
        entry.view = view
      }
      pages.set(page, view.values)
      count += view.count
      kept += view.kept
      done += view.done
      total += view.total
    }
    // An edition can have many linked marks. Keep the previous snapshot
    // when a new translation leaves that page’s marks untouched.
    if (marksChanged) {
      const high = {}
      for (const { view } of cache) if (view.high) Object.assign(high, view.high)
      previous = high
    }
    const percent = total ? Math.floor((100 * done) / total) : kept ? 100 : 0
    return {
      count,
      pages,
      high: previous,
      readable: count > kept,
      progress: { kept, done, total, percent },
    }
  }
}

// A growing index can resubmit an unresolved passage within the same job.
// A fresh explicit request may try again. Stop on repeated bad responses to
// avoid running through the whole document with a misconfigured provider.
export function passageReview(report, pause) {
  const held = new Map()
  let consecutive = 0
  return {
    pending: (block) => held.get(block.key) !== block.text,
    hold(issues) {
      for (const row of issues) held.set(row.key, row.source)
      report(issues)
      if (++consecutive >= 3) pause()
    },
    saved() {
      consecutive = 0
    },
  }
}

export function passageReason(issue, t) {
  return {
    refusal: t('模型拒绝了本次翻译', 'Provider declined to translate'),
    marker: t('译文与原段无法对应', 'Passage markers changed'),
    content: t('译文为空', 'Empty translation'),
  }[issue]
}

// Follow the selected paragraph through page boundaries and loaded blank
// leaves. Do not jump past an unfinished page while indexing is in progress.
export function adjacentPassage(indexed, pages, center, block, step, offset = 0) {
  const page = block && Math.abs(block.page - center) <= 1 ? block.page : center
  const group = indexed.get(page)
  if (group?.length) {
    const at = group.indexOf(block)
    const i = at >= 0 ? at : group.findIndex((b) => b.key === block?.key)
    if (i < 0) return group.find((b) => (b.bottom ?? b.y) >= offset) || group.at(-1)
    if (group[i + step]) return group[i + step]
  }
  for (let n = page + step; n > 0 && n <= pages.length && pages[n - 1]; n += step) {
    const row = indexed.get(n)
    if (row?.length) return step > 0 ? row[0] : row.at(-1)
  }
}
