// Chromium sometimes assigns a CJK radical to a glyph in ToUnicode
// and writes the actual Han character only in the marked-content span.
// Readers that ignore ActualText then display correct ink but cannot find
// the word. Repair only locally printed maps with unambiguous evidence.
// Never infer an ideograph from its appearance, or change user PDF bytes.
import { PDFName, PDFRawStream, PDFArray, decodePDFRawStream } from 'pdf-lib'
const name = PDFName.of
const decode = (stream) => new TextDecoder().decode(decodePDFRawStream(stream).decode())

// Chromium prints some families as one-byte Type 3 fonts and others (e.g.
// Songti SC) as Identity-H CID fonts. Never guess widths for other encodings.
function glyphDigits(font) {
  const type = font?.lookup(name('Subtype'))
  if (type === name('Type3')) return 2
  if (type === name('Type0') && font.lookup(name('Encoding')) === name('Identity-H')) return 4
  return 0
}

// The glyph matcher has already accepted only hex digits and normalized
// them to uppercase. Avoid allocating a substring per glyph in dense pages.
function readHex(s, offset, digits) {
  let value = 0
  for (let k = offset; k < offset + digits; k++) {
    const c = s.charCodeAt(k)
    value = value * 16 + (c <= 57 ? c - 48 : c - 55)
  }
  return value
}
export function mapPrintedHan(doc) {
  const uses = new Map()
  const unsupported = new Set()
  // A transformed span may be emitted inside a form XObject with its
  // own resources. Inspect nested uses before changing any shared font.
  const seen = new Set()
  function collect(resources, streams, depth) {
    if (depth > 12) throw Error('Nested print forms exceed safe depth.')
    const forms = resources?.lookup(name('XObject'))
    for (const [, ref] of forms?.entries() || []) {
      const stream = doc.context.lookup(ref)
      if (
        !(stream instanceof PDFRawStream) ||
        stream.dict.get(name('Subtype')) !== name('Form') ||
        seen.has(stream)
      )
        continue
      seen.add(stream)
      collect(stream.dict.lookup(name('Resources')) || resources, [stream], depth + 1)
    }
    const fonts = resources?.lookup(name('Font'))
    if (!fonts) return
    let font = null,
      digits = 0,
      expected = null
    for (const stream of streams) {
      if (!(stream instanceof PDFRawStream)) continue
      const raw = decode(stream)
      const tokens =
        /\/(F\d+)\s+[-.\d]+\s+Tf\b|\/ActualText\s*<FEFF([0-9A-Fa-f]+)>|\b(EMC|ET|BT|TJ|Tj)\b|<([0-9a-fA-F]+)>\s*Tj\b/g
      for (const [, face, actual, op, glyph] of raw.matchAll(tokens)) {
        if (face) {
          const f = fonts.lookup(name(face))
          digits = glyphDigits(f)
          font = digits ? f : null
        } else if (op) {
          expected = null
          if (op === 'TJ' || op === 'Tj') {
            if (font) unsupported.add(font)
            continue
          }
          if (op !== 'EMC') font = null
        } else if (actual) {
          const code = parseInt(actual, 16)
          expected = actual.length === 4 && code >= 0x3400 && code <= 0x9fff ? actual.toUpperCase() : null
        } else if (glyph) {
          if (font) {
            if (glyph.length % digits) unsupported.add(font)
            if (!uses.has(font)) uses.set(font, new Map())
            const table = uses.get(font)
            const codes = glyph.toUpperCase()
            const value = codes.length === digits ? expected : null
            for (let i = 0; i < codes.length; i += digits) {
              const key = readHex(codes, i, digits)
              const prior = table.get(key)
              // A conflict or unmarked use permanently rules out a repair.
              if (prior === undefined) table.set(key, value)
              else if (prior && prior !== value) table.set(key, null)
            }
          }
          expected = null
        }
      }
    }
  }
  for (const page of doc.getPages()) {
    const contents = page.node.Contents()
    const streams =
      contents instanceof PDFArray ? contents.asArray().map((ref) => doc.context.lookup(ref)) : [contents]
    collect(page.node.Resources(), streams, 0)
  }
  let count = 0
  for (const [font, codes] of uses) {
    if (unsupported.has(font)) continue
    const map = font.lookup(name('ToUnicode'))
    if (!(map instanceof PDFRawStream)) continue
    const src = decode(map)
    const digits = glyphDigits(font)
    const space =
      digits === 2
        ? /\b1\s+begincodespacerange\s*<00>\s*<FF>\s*endcodespacerange/i
        : /\b1\s+begincodespacerange\s*<0000>\s*<FFFF>\s*endcodespacerange/i
    if (!space.test(src)) continue
    const pair =
      digits === 2 ? /<([A-Fa-f0-9]{2})>\s*<([A-Fa-f0-9]{4})>/g : /<([A-Fa-f0-9]{4})>\s*<([A-Fa-f0-9]{4})>/g
    const result = src.replace(/beginbfchar[\s\S]*?endbfchar/g, (section) =>
      section.replace(pair, (match, code, target) => {
        const actual = codes.get(parseInt(code, 16)),
          u = parseInt(target, 16)
        if (!actual || u < 0x2e80 || u > 0x2fdf) return match
        count++
        return '<' + code + '> <' + actual + '>'
      }),
    )
    if (result !== src) font.set(name('ToUnicode'), doc.context.register(doc.context.flateStream(result)))
  }
  return count
}
