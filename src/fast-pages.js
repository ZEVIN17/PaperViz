// Runs only on a disposable worker. Rendering and selection always use PDF.js.
// Any ambiguity rejects the entire speculative index before the first write.
import { PDFDocument, PDFName, ParseSpeeds } from 'pdf-lib'
import { classicInfo } from './classic-info.js'
import { structure } from './structure.js'
function supported(ok) {
  if (!ok) throw new Error('Use full parser')
}
function normalize({ text, bbox, fontSize }, width, height) {
  const { x, y, width: w, height: h } = bbox
  supported(
    [x, y, w, h, fontSize].every(Number.isFinite) &&
      w >= 0 &&
      h > 0 &&
      x >= -1 &&
      y >= -1 &&
      x + w <= width + 2 &&
      y <= height + 1 &&
      !/[\u0000-\u0008\ufffd\ue000-\uf8ff\u0590-\u08ff]/u.test(text),
  )
  return { str: text.replace(/\s+/gu, ' '), width: w, height: h, transform: [fontSize, 0, 0, fontSize, x, y] }
}
export async function fastPages(bytes, Parser) {
  supported(bytes.byteLength <= 32 * 1024 * 1024)
  let meta
  try {
    meta = classicInfo(bytes)
  } catch {}
  const info = meta
    ? null
    : await PDFDocument.load(bytes, {
        updateMetadata: false,
        parseSpeed: ParseSpeeds.Fastest,
        throwOnInvalidObject: true,
      })
  if (info)
    supported(
      !info.isEncrypted &&
        !info.catalog.has(PDFName.of('AcroForm')) &&
        info.getPageCount() > 0 &&
        info.getPageCount() <= 500,
    )
  const doc = new Parser(bytes)
  try {
    const pages = []
    let total = 0
    const count = doc.pageCount()
    supported(count === (meta?.count ?? info.getPageCount()))
    for (let i = 0; i < count; i++) {
      const p = info?.getPage(i)
      const { x, y, width, height } = p ? p.getCropBox() : meta.boxes[i]
      supported(
        x === 0 &&
          y === 0 &&
          width > 0 &&
          height > 0 &&
          width < 14400 &&
          height < 14400 &&
          (!p || (!p.node.has(PDFName.of('UserUnit')) && p.getRotation().angle === 0)),
      )
      const spans = doc.extractSpans(i)
      supported(spans.length <= 12000 && (spans.length > 0 || doc.pageImages(i)?.length > 0))
      const blocks = structure(
        spans.map((s) => normalize(s, width, height)),
        width,
        height,
      )
      const body = blocks.map((b) => b.text).join('\n')
      total += body.length
      supported(total < 4000000 && (!spans.length || body.trim().length))
      pages.push({ num: i + 1, width, height, blocks, body })
    }
    return {
      title: meta ? meta.title : info.getTitle(),
      author: meta ? meta.author : info.getAuthor(),
      pages,
    }
  } finally {
    doc.free()
  }
}
