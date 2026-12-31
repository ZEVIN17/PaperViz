// Only touch an isolated copy of the translation pane. A raw text showing
// command is replaceable when the independent PDF.js display list agrees
// on the operator sequence. Byte-preserving edits leave unrelated operators,
// including paths, images, kerning and whitespace, unchanged.
import { PDFDocument, PDFArray, PDFName, PDFRawStream, decodePDFRawStream } from 'pdf-lib'
const name = PDFName.of
const guard = (ok) => {
  if (!ok) throw new Error('Uncertain PDF operator sequence')
}
const space = /[\t\n\f\r \x00]/
const boundary = /[\t\n\f\r \x00()[\]<>/%]/
function latin(bytes) {
  let s = ''
  for (let i = 0; i < bytes.length; i += 16384) s += String.fromCharCode(...bytes.subarray(i, i + 16384))
  return s
}
function* commands(bytes) {
  const s = latin(bytes)
  let start = 0,
    i = 0,
    nesting = 0,
    word
  while (i < s.length) {
    const c = s[i]
    if (space.test(c)) {
      i++
      continue
    }
    if (c === '%') {
      while (i < s.length && s[i] !== '\n' && s[i] !== '\r') i++
      continue
    }
    const from = i++
    if (c === '(') {
      let level = 1
      while (i < s.length && level) {
        const ch = s[i++]
        if (ch === '\\') i++
        else if (ch === '(') level++
        else if (ch === ')') level--
      }
      guard(level === 0)
    } else if (c === '<' && s[i] !== '<') {
      i = s.indexOf('>', i) + 1
      guard(i > 0)
    } else if (c === '<' || c === '[') {
      if (c === '<') i++
      if (!nesting) start = from
      nesting++
      continue
    } else if (c === '>' || c === ']') {
      if (c === '>') i++
      nesting--
      guard(nesting >= 0)
      if (!nesting) word = s.slice(start, i)
      continue
    } else {
      while (i < s.length && !boundary.test(s[i])) i++
    }
    if (nesting) continue
    const v = s.slice(from, i)
    if (v === 'Tj' || v === 'TJ') {
      guard(word && (v === 'TJ' ? word[0] === '[' : word[0] === '<' || word[0] === '('))
      yield { start, end: i, word }
    } else if (v === 'Do') {
      guard(word?.startsWith('/'))
      yield { form: word.slice(1) }
    } else if (v === 'BI' || v === "'" || v === '"') {
      guard(false)
    }
    word = v
    start = from
  }
  guard(!nesting)
}
// Parse only a flat TJ array of literal/hexadecimal strings and numbers.
// Cross-check every cell gap against PDF.js before retaining neighboring
// bytes. An ambiguous array is left intact with a linked translation note.
function selective(run, op, mask) {
  const raw = op.word
  guard(raw[0] === '[' && raw.endsWith(']') && run.cells?.length)
  const slices = []
  let start = 1,
    i = 1
  while (i < raw.length - 1) {
    const c = raw[i++]
    if (space.test(c)) continue
    if (c === '(') {
      let level = 1
      while (i < raw.length && level) {
        const ch = raw[i++]
        if (ch === '\\') i++
        else if (ch === '(') level++
        else if (ch === ')') level--
      }
      guard(!level)
    } else if (c === '<') {
      i = raw.indexOf('>', i) + 1
      guard(i > 0)
    } else {
      const index = i - 1
      while (i < raw.length && !boundary.test(raw[i])) i++
      const value = Number(raw.slice(index, i))
      guard(Number.isFinite(value))
      if (value <= -1050) {
        guard(run.cells[slices.length]?.space === value)
        slices.push({ start: op.start + start, end: op.start + index })
        start = i
      }
    }
  }
  slices.push({ start: op.start + start, end: op.start + raw.length - 1 })
  guard(slices.length === run.cells.length)
  return [...mask]
    .sort((a, b) => a - b)
    .map((n) => ({ ...slices[n], advance: run.cells[n].advance, segment: true }))
}
function rewrite(stream, data, replacements, context) {
  const pieces = []
  let pos = 0,
    size = 0
  for (const { start, end, advance, segment } of replacements) {
    const shift = Number(advance.toFixed(5))
    const bytes = new TextEncoder().encode(segment ? ' ' + shift + ' ' : '[' + shift + '] TJ')
    pieces.push(data.subarray(pos, start), bytes)
    size += start - pos + bytes.length
    pos = end
  }
  pieces.push(data.subarray(pos))
  const output = new Uint8Array(size + data.length - pos)
  pos = 0
  for (const part of pieces) {
    output.set(part, pos)
    pos += part.length
  }
  const cleaned = context.flateStream(output)
  for (const [k, v] of stream.dict?.entries() || [])
    if (!['/Length', '/Filter', '/DecodeParms', '/DL'].includes(k.toString())) cleaned.dict.set(k, v)
  return cleaned
}
export function removeInk(page, geometry, hidden, partial = new Map()) {
  const context = page.doc.context
  const plans = new Map()
  let index = 0,
    bytes = 0
  function decode(stream) {
    guard(stream instanceof PDFRawStream)
    const data = decodePDFRawStream(stream).decode()
    bytes += data.length
    guard(bytes < 48 * 1024 * 1024)
    return data
  }
  function content(stream) {
    if (!(stream instanceof PDFArray)) return decode(stream)
    // PDF.js StreamsSequenceStream inserts a newline between chunks.
    // A TJ operand and its operator can straddle that boundary. The
    // separator also prevents adjacent commands from becoming one token.
    const parts = stream.asArray().map((ref) => decode(context.lookup(ref)))
    const joined = new Uint8Array(parts.reduce((n, part) => n + part.length + 1, 0))
    let offset = 0
    for (const part of parts) {
      joined.set(part, offset)
      offset += part.length
      joined[offset++] = 10
    }
    return joined
  }
  function visit(stream, resources, level, put) {
    guard(level <= 12)
    const data = content(stream)
    const replacements = []
    for (const op of commands(data)) {
      if (op.form) {
        const objects = resources?.lookup(name('XObject')),
          key = name(op.form)
        const form = objects?.lookup(key)
        guard(form)
        if (form.dict?.get(name('Subtype')) === name('Form')) {
          visit(form, form.dict.lookup(name('Resources')) || resources, level + 1, (ref) =>
            objects.set(key, ref),
          )
        }
      } else {
        const run = geometry.runs[index++]
        guard(run)
        if (hidden.has(run.operator)) {
          guard(run.supported && Number.isFinite(run.advance))
          if (partial.has(run.operator)) replacements.push(...selective(run, op, partial.get(run.operator)))
          else replacements.push({ start: op.start, end: op.end, advance: run.advance })
        }
      }
    }
    const prev = plans.get(stream)
    if (prev) {
      guard(JSON.stringify(prev.replacements) === JSON.stringify(replacements))
      prev.puts.push(put)
    } else plans.set(stream, { data, replacements, puts: [put] })
  }
  const contents = page.node.Contents()
  const resources = page.node.Resources()
  visit(contents, resources, 0, (ref) => page.node.set(name('Contents'), ref))
  if (index !== geometry.runs.length)
    throw new Error('Mismatched operators ' + index + ' vs ' + geometry.runs.length)
  for (const [key, { data, replacements, puts }] of plans) {
    if (!replacements.length) continue
    const ref = context.register(rewrite(key, data, replacements, context))
    puts.forEach((put) => put(ref))
  }
}

// Use a separate one-page document when hiding a complete operator would
// also remove neighboring table cells or alter a following pen position.
const sources = new WeakMap()
export async function plate(pdf, num, layout) {
  if (!sources.has(pdf))
    sources.set(
      pdf,
      pdf.getData().then((bytes) => PDFDocument.load(bytes, { updateMetadata: false })),
    )
  const source = await sources.get(pdf)
  const copy = await PDFDocument.create()
  const [page] = await copy.copyPages(source, [num - 1])
  removeInk(page, layout.geometry, layout.hidden, layout.partial)
  copy.addPage(page)
  return copy.save()
}
