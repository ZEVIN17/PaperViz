// Identify text lines, keep separated table cells in one row, and read a
// page with a reliable central gutter down the left column before the right.
export function readingLines(items, width, height, x0 = 0, y0 = 0) {
  // A normal word gap and a narrow two-column gutter can both fall under
  // the traditional 2em join threshold. Look for a repeating right column
  // before joining spans, so fully justified lines never eat the next one.
  const counts = new Map()
  for (const it of items) {
    if (!it.transform || it.width < width * 0.12 || it.str?.trim().length < 8) continue
    const x = it.transform[4] - x0
    if (x < width * 0.46 || x > width * 0.62) continue
    const bin = Math.round((100 * x) / width)
    counts.set(bin, (counts.get(bin) || 0) + 1)
  }
  const repeated = [...counts].filter(([, n]) => n >= 4).sort((a, b) => a[0] - b[0])[0]
  const gutter = repeated ? (width * repeated[0]) / 100 : null
  let lines = [],
    last
  for (const i of items) {
    if (!i.str?.trim() || !i.transform) continue
    const x = i.transform[4] - x0,
      y = height - i.transform[5] + y0,
      h = Math.abs(i.height) || 12
    if (
      last &&
      Math.abs(y - last.y) < Math.min(h, last.h) * 0.45 &&
      x >= last.end - 3 &&
      x - last.end < h * 2 &&
      !(
        gutter &&
        last.x < width * 0.4 &&
        x >= gutter - width * 0.012 &&
        x <= gutter + width * 0.044 &&
        last.end <= gutter - width * 0.006 &&
        x - last.end > h * 0.55
      )
    ) {
      last.text += (x - last.end > h * 0.16 ? ' ' : '') + i.str
      last.end = x + i.width
      last.parts.push(i)
    } else {
      last = { text: i.str, x, y, h, end: x + i.width, parts: [i] }
      lines.push(last)
    }
  }
  // Rotate/vertical and RTL documents retain the PDF's own logical sequence.
  if (items.some((i) => i.dir === 'rtl' || i.dir === 'ttb' || Math.abs(i.transform?.[1] || 0) > 0.5))
    return lines
  const rows = []
  for (const line of [...lines].sort((a, b) => a.y - b.y)) {
    const prev = rows.at(-1)
    if (prev && Math.abs(line.y - prev[0].y) < Math.min(line.h, prev[0].h) * 0.32) prev.push(line)
    else rows.push([line])
  }
  const byPosition = rows.flatMap((row) => row.sort((a, b) => a.x - b.x))
  const tables = rows.filter(
    (row) => row.length >= 3 && row.filter((l) => l.text.trim().length < 32).length >= 3,
  )
  if (!gutter && tables.length >= 3) return byPosition
  const left = byPosition.filter((l) => l.end < width * 0.53 && l.x < width * 0.3 && l.text.length > 10)
  const right = byPosition.filter((l) => l.x > width * 0.47 && l.x < width * 0.66 && l.text.length > 10)
  if (left.length < 5 || right.length < 5) return byPosition
  const top = Math.max(left[0].y, right[0].y) - 4
  // An isolated footer in one margin is outside both column runs.
  const bodyEnd = (column) => {
    const last = column.at(-1),
      previous = column.at(-2)
    return last.y > height * 0.92 && last.y - previous.y > 3 * last.h ? previous.y : last.y
  }
  const bottom = Math.max(bodyEnd(left), bodyEnd(right)) + 4
  // Keep each spanning table, caption and figure label at its physical
  // location. Read the column bands on either side of it independently.
  // A table elsewhere on the page is not evidence for reading body prose
  // across the gutter one line at a time.
  const boundary = gutter ? gutter - width * 0.012 : width * 0.47
  const across = new Set(tables.length >= 3 ? tables : [])
  const result = []
  let lhs = [],
    rhs = []
  function flush() {
    result.push(...lhs, ...rhs)
    lhs = []
    rhs = []
  }
  for (const row of rows) {
    if (
      row[0].y < top ||
      row[0].y > bottom ||
      across.has(row) ||
      row.some((l) => l.x < width * 0.39 && l.end > width * 0.61)
    ) {
      flush()
      result.push(...row)
    } else {
      for (const l of row) (l.x < boundary ? lhs : rhs).push(l)
    }
  }
  flush()
  return result
}
export function group(lines, height) {
  // A raised reference can sort ahead of the end of a hyphenated
  // word on the next baseline. Read the suffix first and leave the
  // reference at its own original coordinates.
  const ordered = lines.slice()
  for (let i = 1; i + 1 < ordered.length; i++) {
    const prev = ordered[i - 1],
      mark = ordered[i],
      part = ordered[i + 1]
    if (
      /[a-z]{2}-$/i.test(prev.text.trim()) &&
      /^\d+(?:[,–-]\d+)*$/.test(mark.text.trim()) &&
      /^[a-z]{2,14}[).,;:]?$/.test(part.text.trim()) &&
      mark.h < part.h * 0.8 &&
      Math.abs(prev.h - part.h) < 1.5 &&
      prev.y < mark.y &&
      mark.y < part.y &&
      part.y - prev.y < part.h * 1.64 &&
      Math.abs(part.x - prev.x) < part.h * 0.5 &&
      Math.abs(part.end - mark.x) < part.h * 0.4
    ) {
      ordered[i] = part
      ordered[++i] = mark
    }
  }
  const blocks = []
  let last
  for (const l of ordered) {
    const prev = blocks.at(-1)
    if (
      last &&
      l.y > last.y &&
      l.y - last.y < 1.64 * l.h &&
      Math.abs(l.x - last.x) < l.h * 1.8 &&
      Math.abs(l.h - last.h) < 1.5 &&
      !/^(?:(?:Fig(?:ure)?\.?|Table|图|表)\s*\d|\[\d+\])/i.test(l.text)
    ) {
      prev.text += (/[\u3400-\u9fff-]$/.test(prev.text) ? '' : ' ') + l.text.trim()
      prev.bottom = l.y / height
    } else
      blocks.push({
        text: l.text.trim(),
        x: l.x,
        y: Math.max(0, (l.y - l.h) / height),
        bottom: l.y / height,
      })
    last = l
  }
  return blocks
}
export function structure(items, width, height) {
  return group(readingLines(items, width, height), height).map((b) => ({
    ...b,
    x: b.x / width,
  }))
}
