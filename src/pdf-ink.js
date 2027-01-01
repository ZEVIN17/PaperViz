// Only touch an isolated copy of the translation pane. A raw text showing
// command is replaceable when the independent PDF.js display list agrees
// on the operator sequence. Byte-preserving edits leave unrelated operators,
// including paths, images, kerning and whitespace, unchanged.
import { PDFDocument, PDFArray, PDFName, PDFRawStream, decodePDFRawStream } from 'pdf-lib'
const name = PDFName.of
const guard = (ok) => {
  if (!ok) throw new Error('Uncertain PDF operator sequence')
}
// Both tokenizers read the original one-byte PDF alphabet. Only a
// whitespace byte can be skipped without interpreting the delimiter.
const delimiter = new Uint8Array(256)
for (const c of '\t\n\f\r \x00') delimiter[c.charCodeAt(0)] = 1
for (const c of '()[]<>/%') delimiter[c.charCodeAt(0)] = 2
const decoder = new TextDecoder('latin1')
function latin(bytes) {
  // WHATWG Latin-1 decodes some bytes as Windows-1252. Restore them so
  // both offsets and raw PDF names still match the original byte stream.
  return decoder.decode(bytes).replace(/[^\x00-\xff]/g, (_, i) => String.fromCharCode(bytes[i]))
}
function* commands(bytes) {
  const s = latin(bytes)
  let start = 0,
    i = 0,
    nesting = 0,
    word
  while (i < s.length) {
    const c = s[i]
    if (delimiter[s.charCodeAt(i)] === 1) {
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
      while (i < s.length && !delimiter[s.charCodeAt(i)]) i++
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
    if (delimiter[c.charCodeAt(0)] === 1) continue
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
      while (i < raw.length && !delimiter[raw.charCodeAt(i)]) i++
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
function rewrite(stream, data, replacements, context, embedding) {
  // Only numeric offsets and fixed ASCII syntax are inserted. Their
  // character count is also their byte count, unlike the original PDF text.
  const encoder = new TextEncoder()
  const shifts = []
  let length = data.length
  for (const { start, end, advance, segment } of replacements) {
    const shift = Number(advance.toFixed(5))
    const text = segment ? ' ' + shift + ' ' : '[' + shift + '] TJ'
    length += text.length - (end - start)
    shifts.push(text)
  }
  const output = new Uint8Array(length)
  let from = 0,
    pos = 0
  for (let i = 0; i < replacements.length; i++) {
    const { start, end } = replacements[i]
    output.set(data.subarray(from, start), pos)
    pos += start - from
    const text = shifts[i]
    pos += encoder.encodeInto(text, output.subarray(pos)).written
    from = end
  }
  output.set(data.subarray(from), pos)
  // An embedded page is immediately decoded and compressed by pdf-lib.
  // Keep its top-level contents transient. Saved pages and reusable Form
  // XObjects still require registered, compressed streams.
  const cleaned = embedding ? context.stream(output) : context.flateStream(output)
  for (const [k, v] of stream.dict?.entries() || [])
    if (!['/Length', '/Filter', '/DecodeParms', '/DL'].includes(k.toString())) cleaned.dict.set(k, v)
  return cleaned
}
export function removeInk(page, geometry, hidden, partial = new Map(), { embedding = false } = {}) {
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
  // Forms can be referenced on both sides and on other pages. Clone
  // only dictionaries along changed paths, including nested Forms. A
  // child without its own resources uses the caller's dictionary.
  function replace(scope, key, ref) {
    if (!scope.copy) {
      scope.copy = scope.source.clone()
      scope.copy.set(name('XObject'), scope.source.lookup(name('XObject')).clone())
    }
    scope.copy.lookup(name('XObject')).set(key, ref)
  }
  function visit(stream, parent, level) {
    guard(level <= 12)
    const own = level && stream.dict?.lookup(name('Resources'))
    const scope = own ? { source: own } : parent
    const data = content(stream)
    const replacements = [],
      children = []
    for (const op of commands(data)) {
      if (op.form) {
        const key = name(op.form)
        const form = scope.source?.lookup(name('XObject'))?.lookup(key)
        guard(form)
        if (form.dict?.get(name('Subtype')) === name('Form'))
          children.push([key, visit(form, scope, level + 1)])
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
    if (prev) guard(JSON.stringify(prev.replacements) === JSON.stringify(replacements))
    const plan = prev || { data, replacements }
    plans.set(stream, plan)
    // Do not register a single edit until the entire operator list agrees.
    return () => {
      for (const [key, commit] of children) {
        const ref = commit()
        if (ref) replace(scope, key, ref)
      }
      if (!plan.replacements.length && !(own && scope.copy)) return
      if (!plan.ref) {
        const transient = !level && embedding
        const edited = plan.replacements.length
          ? rewrite(stream, plan.data, plan.replacements, context, transient)
          : stream.clone()
        if (own && scope.copy) edited.dict.set(name('Resources'), scope.copy)
        plan.ref = transient ? edited : context.register(edited)
      }
      return plan.ref
    }
  }
  const scope = { source: page.node.Resources() }
  const commit = visit(page.node.Contents(), scope, 0)
  if (index !== geometry.runs.length)
    throw new Error('Mismatched operators ' + index + ' vs ' + geometry.runs.length)
  const ref = commit()
  if (ref) page.node.set(name('Contents'), ref)
  if (scope.copy) page.node.set(name('Resources'), scope.copy)
}

// Use a separate one-page document when hiding a complete operator would
// also remove neighboring table cells or alter a following pen position.
const sources = new WeakMap()
async function renderPlate(source, num, layout) {
  const input = await source
  const copy = await PDFDocument.create()
  const [page] = await copy.copyPages(input, [num - 1])
  removeInk(page, layout.geometry, layout.hidden, layout.partial)
  copy.addPage(page)
  return copy.save()
}

// The caller can mutate both masks while a plate is being generated.
// Compare with the private snapshot, including every selected table cell.
function sameMembers(a, b) {
  if (a.size !== b?.size) return false
  for (const key of a) if (!b.has(key)) return false
  return true
}
function samePartial(a, b) {
  if ((a?.size || 0) !== b.size) return false
  if (!b.size) return true
  for (const key of a.keys()) if (!sameMembers(a.get(key), b.get(key))) return false
  return true
}

export async function plate(pdf, num, layout) {
  let state = sources.get(pdf)
  if (!state) {
    // Reduce timer waits on compact papers. Keep the default, more
    // frequent yield points for large inputs on the renderer thread.
    const source = pdf.getData().then((bytes) =>
      PDFDocument.load(bytes, {
        updateMetadata: false,
        parseSpeed: bytes.byteLength <= 1024 * 1024 ? 200 : undefined,
      }),
    )
    state = { source, pages: new Map() }
    sources.set(pdf, state)
    source.catch(() => sources.delete(pdf))
  }
  // Zoom changes raster resolution only. Reuse the page's vector bytes
  // for the same operator and table cell mask. PDF.js transfers buffers
  // to its worker, so always hand out a fresh, transferable copy.
  const { pages } = state
  let entry = pages.get(num)
  pages.delete(num)
  if (
    !entry ||
    entry.geometry !== layout.geometry ||
    !sameMembers(layout.hidden, entry.hidden) ||
    !samePartial(layout.partial, entry.partial)
  ) {
    const hidden = new Set(layout.hidden)
    const partial = new Map()
    for (const [k, v] of layout.partial || []) partial.set(k, new Set(v))
    const plan = { geometry: layout.geometry, hidden, partial }
    entry = { ...plan, pending: renderPlate(state.source, num, plan) }
  }
  // Keep no more than four nearby pages of at most 4 MiB each.
  if (pages.size >= 4) pages.delete(pages.keys().next().value)
  pages.set(num, entry)
  let data
  try {
    data = await entry.pending
    return data.slice()
  } finally {
    if ((!data || data.byteLength > 4 * 1024 * 1024) && pages.get(num) === entry) pages.delete(num)
  }
}
