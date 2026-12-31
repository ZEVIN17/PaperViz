// Keep the actual PDF page as the only stored address. Labels are an
// additional, per-document way to reach it. Never extrapolate from a few
// pages, unverified OCR or a recurrent number in the body of a table.
const verifiedFooters = new WeakSet()
export function pageLabels(pages, declared) {
  const inferred = footerSequence(pages)
  if (declared?.length === pages.length && declared.some((s, i) => s && s !== String(i + 1))) {
    const labels = declared.map((s) =>
      typeof s === 'string' && s.length <= 32 && !/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/u.test(s)
        ? s.trim()
        : '',
    )
    // Appendices sometimes restart at 1. Prefer the unbroken printed
    // sequence for display, but keep the explicit labels for lookup.
    const repeated = new Set(labels).size !== labels.length
    if (inferred && repeated) return { labels: inferred, inferred: true, alternate: labels }
    return { labels, inferred: false, alternate: inferred }
  }
  return inferred ? { labels: inferred, inferred: true } : null
}

function footerSequence(pages) {
  if (pages.length < 4 || !pages.at(-1)) return null
  const labels = []
  let center
  for (const page of pages) {
    if (!page || page.ocrActive || !Array.isArray(page.blocks)) return null
    const candidates = page.blocks.filter(
      (b) => b.y >= 0.9 && b.y < 0.99 && b.x >= 0.39 && b.x < 0.56 && /^[1-9]\d{0,5}$/.test(b.text),
    )
    if (candidates.length !== 1) return null
    const item = candidates[0]
    if (!center) {
      center = item
      if (item.text === '1') return null
    }
    if (
      Math.abs(item.x - center.x) > 0.03 ||
      Math.abs(item.y - center.y) > 0.012 ||
      Number(item.text) !== Number(center.text) + labels.length
    )
      return null
    labels.push(item.text)
  }
  // Only freeze this newly derived sequence, never the PDF catalog
  // or the caller's page records. Its verification then holds for life.
  verifiedFooters.add(Object.freeze(labels))
  return labels
}

export function destinationFor(input, count, index) {
  const text = input.trim()
  const physical = /^\d+$/.test(text) ? Number(text) : 0
  if (physical >= 1 && physical <= count) return physical
  const label = text.replace(/^#/, '')
  if (!index || !label) return null
  let found = null
  for (const series of [index.labels, index.alternate]) {
    // Only footerSequence has verified every consecutive number. Declared
    // labels may repeat, or conflict with this page in the other series.
    if (verifiedFooters.has(series)) {
      if (!/^[1-9]\d{0,5}$/.test(label)) continue
      const offset = Number(label) - Number(series[0])
      if (
        Number.isSafeInteger(offset) &&
        offset >= 0 &&
        offset < series.length &&
        series[offset] === label
      ) {
        if (found && found !== offset + 1) return null
        found = offset + 1
      }
      continue
    }
    const i = series?.indexOf(label) ?? -1
    if (i < 0) continue
    if (series.indexOf(label, i + 1) !== -1 || (found && found !== i + 1)) return null
    found = i + 1
  }
  return found
}
