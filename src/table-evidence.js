// Reflow only an unambiguous numerical table in a *copy* of the claimed
// page. The library, search index, OCR and full-text modes retain their
// original text. Neither coordinates nor extra requests go to a model.
import { classify } from './vision-index.js'

const number = /^[+−-]?(?:\d[\d,]*(?:\.\d+)?|\.\d+)(?:[Ee][+−-]?\d+)?[%‰]?$/
function splitRow(row) {
  const parts = row.text.split(/\s+/)
  const values = []
  while (parts.length > 1) {
    const last = parts.at(-1)
    if (number.test(last)) {
      if (parts.length > 3 && parts.at(-2) === '±' && number.test(parts.at(-3)))
        values.unshift(parts.splice(-3).join(' '))
      else values.unshift(parts.pop())
    } else if (/^(?:[–—−-]|N\/A)$/i.test(last)) values.unshift(parts.pop())
    else break
  }
  return { label: parts.join(' '), values }
}

function byLine(blocks) {
  const result = []
  for (const b of blocks.sort((a, b) => a.bottom - b.bottom)) {
    const last = result.at(-1)
    if (last && b.bottom - last.bottom < 0.003) last.cells.push(b)
    else result.push({ bottom: b.bottom, cells: [b] })
  }
  for (const row of result) {
    row.cells.sort((a, b) => a.x - b.x)
    row.x = row.cells[0].x
    row.top = Math.min(...row.cells.map((b) => b.y))
    row.text = row.cells.map((b) => b.text).join(' ')
  }
  return result
}

// Walk physical rows starting at the caption. Reject uneven column counts,
// ambiguous header names, nearby prose and misplaced regions. Empty cells
// must be marked explicitly in the PDF. A missing glyph is never filled in.
function grid(blocks, caption, above) {
  const candidates = blocks.filter((b) => (above ? b.bottom <= caption.y : b.y >= caption.bottom))
  const lines = byLine(candidates)
  if (above) lines.reverse()
  const rows = []
  let edge = above ? caption.y : caption.bottom
  for (const r of lines) {
    if (
      (above ? edge - r.bottom : r.top - edge) > 0.045 ||
      r.text.length > 170 ||
      r.bottom - r.top > 0.034 ||
      /[|\r\n]/.test(r.text) ||
      /^(?:fig(?:ure)?\.?|table|图|表)\s*\d/i.test(r.text) ||
      r.cells.some((b) => b.text.length > 90) ||
      (r.cells.length === 1 && /[。.!?]$/.test(r.text) && r.text.length > 18)
    )
      break
    rows.push(r)
    edge = above ? r.top : r.bottom
  }
  if (above) rows.reverse()
  if (rows.length < 4 || rows.length > 60) return
  const [header, ...others] = rows
  if (header.cells.length < 2 || splitRow(header).values.length) return
  const labels = header.cells.slice(1).flatMap((b) => b.text.trim().split(/\s+/))
  if (
    labels.length > 12 ||
    new Set(labels).size !== labels.length ||
    labels.some((s) => !/[\p{L}]/u.test(s))
  )
    return
  const output = [[header.cells[0].text, ...labels].join(' | ')]
  const records = []
  let numeric = 0
  for (const r of others) {
    const { label, values } = splitRow(r)
    if (!values.length) {
      if (r.cells.length > 1 || r.text.length > 60 || number.test(label)) return
      output.push(r.text)
      continue
    }
    if (
      values.length !== labels.length ||
      number.test(label) ||
      label.includes('±') ||
      Math.abs(r.x - header.x) > 0.045 ||
      !/\p{L}/u.test(label)
    )
      return
    records.push({ label, values, cells: r.cells, line: output.length })
    output.push([label, ...values].join(' | '))
    numeric++
  }
  if (numeric < 3 || numeric < others.length * 0.6) return
  return { output, labels, records, cells: new Set(rows.flatMap((r) => r.cells)), header: header.cells }
}

function region(blocks, caption, above) {
  const right = caption.x >= 0.49
  const side = blocks.filter((b) => b.x >= 0.49 === right)
  const narrow = grid(side, caption, above)
  if (right || side.length === blocks.length) return narrow
  // Wide tables have a header on the left and repeated rows ending in the
  // right half. A second table with its own caption must stay separate.
  const wide = grid(blocks, caption, above)
  if (!wide) return narrow
  const rightCells = [...wide.cells].filter((b) => b.x >= 0.49)
  if (!rightCells.length) return narrow
  if (rightCells.length < 3 || rightCells.some((b) => !wide.header.includes(b) && /[\p{L}]/u.test(b.text)))
    return
  if (narrow) {
    const last = wide.header.at(-1)
    if (last.x < 0.49 || !rightCells.slice(1).every((b) => Math.abs(b.x - last.x) < 0.05)) return
  }
  return wide
}
export function readTable(page, tag) {
  const blocks = page?.blocks
  if (
    !Array.isArray(blocks) ||
    blocks.length > 900 ||
    blocks.some(
      (b) =>
        !b ||
        typeof b.text !== 'string' ||
        !b.text.trim() ||
        ![b.x, b.y, b.bottom].every((n) => Number.isFinite(n) && n >= 0 && n <= 1) ||
        b.y >= b.bottom,
    ) ||
    blocks.map((b) => b.text).join('\n') !== page.body
  )
    return
  const matches = blocks.filter(
    (b) => /^(?:table|表)[^:：]{1,12}[:：]/i.test(b.text) && classify(b)?.tag === tag,
  )
  if (matches.length !== 1) return
  const caption = matches[0]
  const before = region(blocks, caption, true)
  const after = region(blocks, caption, false)
  if (Boolean(before) === Boolean(after)) return
  const result = before || after
  const kept = blocks.filter((b) => !result.cells.has(b) && b !== caption).map((b) => b.text)
  const { output, labels, records } = result
  return { prefix: [...kept, caption.text], caption: classify(caption).label, output, labels, records }
}

// Draft edits and clicks on different numbers can reuse their last successful
// result only while all inputs to grouping and validation are identical.
// Block identity matters too: duplicate blocks invalidate cell anchors.
export function reuseTableResult(read) {
  const latest = new WeakMap()
  return (page, tag) => {
    const prior = latest.get(page)
    if (
      prior &&
      prior.tag === tag &&
      prior.body === page.body &&
      prior.ocr === page.ocrActive &&
      Array.isArray(page.blocks) &&
      prior.blocks.length === page.blocks.length &&
      prior.blocks.every((b, i) => {
        const row = page.blocks[i]
        return (
          row === b.row && row.text === b.text && row.x === b.x && row.y === b.y && row.bottom === b.bottom
        )
      })
    )
      return prior.result
    const result = read(page, tag)
    if (result === undefined) return
    const blocks = page.blocks.map((row) => ({
      row,
      text: row.text,
      x: row.x,
      y: row.y,
      bottom: row.bottom,
    }))
    latest.set(page, { tag, body: page.body, ocr: page.ocrActive, blocks, result })
    return result
  }
}

export const tablePage = reuseTableResult((page, tag) => {
  const table = readTable(page, tag)
  if (table) return [...table.prefix, ...table.output].join('\n')
})

export function tableLookup(q, targets) {
  if (
    targets.size !== 1 ||
    !/\b(?:scores?|rates?|values?|precision|accurac(?:y|ies)|how many|report(?:ed)?|quantities|numbers?|give|list|respectively|rows?|columns?|higher|lower)\b|多少|各是|得分|数值|核对|分数|几分|数字|精度|列出/i.test(
      q,
    )
  )
    return
  if (
    /\b(?:why|explain|cause|attribute|outside|other tables?|across pages?)\b|为什么|解释|归因|全文|其他表/.test(
      q,
    )
  )
    return
  const [tag] = targets
  return tag.startsWith('table') ? tag : undefined
}
