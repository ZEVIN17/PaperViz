// Most born-digital papers have a cross-reference stream (use PDFDocument).
// For a single classical xref table, seek the metadata and page dictionaries instead of
// parsing every compressed page stream a second time to obtain two strings.
import { PDFObjectParser, PDFContext, PDFName, PDFDict, PDFRef, PDFString, PDFHexString } from 'pdf-lib'
const ascii = new TextDecoder('latin1')
const name = PDFName.of
export function classicInfo(bytes) {
  const end = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(ascii.decode(bytes.subarray(-512)))
  if (!end) return null
  const at = Number(end[1])
  if (at <= 0 || at >= bytes.length || bytes.length - at > 512000) return null
  const tail = ascii.decode(bytes.subarray(at)),
    prefix = /^xref\s+0\s+(\d+)[ \t]*(?:\r\n|\n|\r)/.exec(tail)
  if (!prefix || !Number(prefix[1])) return null
  const start = prefix[0].length,
    trailer = start + 20 * Number(prefix[1])
  const trailerPrefix=/^\s*trailer/.exec(tail.slice(trailer))
  if (!trailerPrefix) return null
  const context = PDFContext.create()
  const dict = (pos) => {
    const obj = PDFObjectParser.forBytes(bytes.subarray(pos, pos + 65536), context).parseObject()
    if (!(obj instanceof PDFDict)) throw Error('Expected dictionary')
    return obj
  }
  const table = dict(at + trailer + trailerPrefix[0].length)
  if (['Prev', 'XRefStm', 'Encrypt'].some((k) => table.has(name(k)))) return null
  const resolve = (ref) => {
    if (!(ref instanceof PDFRef) || ref.objectNumber >= Number(prefix[1])) throw Error('Missing ref')
    const j = start + 20 * ref.objectNumber
    const row = /^(\d{10}) (\d{5}) n/.exec(tail.slice(j, j + 20))
    if (!row || +row[2] !== ref.generationNumber || +row[1] >= at) throw Error('Invalid xref')
    const offset = Number(row[1]),
      head = ascii.decode(bytes.subarray(offset, offset + 48))
    const expected = ref.objectNumber + ' ' + ref.generationNumber + ' obj'
    if (!head.startsWith(expected)) throw Error('Invalid object')
    return dict(offset + expected.length)
  }
  const root = resolve(table.get(name('Root')))
  if (root.has(name('AcroForm')) || root.get(name('Type')) !== name('Catalog')) return null
  const tree = resolve(root.get(name('Pages')))
  const count = tree.get(name('Count')).asNumber()
  if (!Number.isSafeInteger(count) || count < 1 || count > 500) return null
  const kids = tree.get(name('Kids')).asArray()
  // Read dimensions in one tree pass. The WASM getters walk from the
  // root for each individual page, which turns a long book quadratic.
  if (kids.length !== count || tree.has(name('Rotate')) || tree.has(name('UserUnit'))) return null
  const boxes = kids.map((ref) => {
    const leaf = resolve(ref)
    if (
      leaf.get(name('Type')) !== name('Page') ||
      leaf.has(name('UserUnit')) ||
      leaf.get(name('Rotate'))?.asNumber()
    )
      throw Error('Nonstandard page tree')
    const media = leaf.get(name('MediaBox')) || tree.get(name('MediaBox'))
    const box = leaf.get(name('CropBox')) || tree.get(name('CropBox')) || media
    const values = box.asArray().map((v) => v.asNumber())
    if (values.length !== 4 || values[0] || values[1] || !(values[2] > 0 && values[3] > 0))
      throw Error('Crop offset')
    return { width: values[2], height: values[3], x: 0, y: 0 }
  })
  const info = table.has(name('Info')) ? resolve(table.get(name('Info'))) : null
  const value = (key) => {
    const field = info?.get(name(key))
    if (field == null) return
    if (field instanceof PDFString || field instanceof PDFHexString) return field.decodeText()
    throw Error('Indirect field')
  }
  return { title: value('Title'), author: value('Author'), count, boxes }
}
