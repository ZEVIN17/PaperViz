import { aligned } from './aligned.js'
import { checkExport, exportCheckpoint } from './translation-export.js'
import { PDFDocument, degrees, rgb, StandardFonts } from 'pdf-lib'

function validate(page, num) {
  const bad = () => new Error('Incomplete translation on page ' + num + ' / 第 ' + num + ' 页译文不完整')
  const { blocks, translations, body } = page || {}
  if (
    !Array.isArray(blocks) ||
    !Array.isArray(translations) ||
    blocks.length !== translations.length ||
    (!blocks.length && body?.trim())
  )
    throw bad()
  for (let i = 0; i < blocks.length; i++) {
    if (!blocks[i]?.text?.trim() || typeof translations[i] !== 'string' || !translations[i].trim())
      throw bad()
  }
  return page
}

// The left half is a PDF form XObject, never a raster screenshot. Original
// page rotation is applied explicitly because /Rotate is not part of a form.
function geometry(page) {
  const { x, y, width: w, height: h } = page.getCropBox()
  const turn = ((page.getRotation().angle % 360) + 360) % 360
  if (![0, 90, 180, 270].includes(turn) || !(w > 0 && h > 0)) throw Error('Invalid page box / 页面尺寸无效')
  return {
    bounds: { left: x, bottom: y, right: x + w, top: y + h },
    width: turn % 180 ? h : w,
    height: turn % 180 ? w : h,
    left: turn === 180 ? w : turn === 270 ? h : 0,
    bottom: turn === 90 ? w : turn === 180 ? h : 0,
    turn,
  }
}

/** Join page-indexed translations to a pristine source document. */
export async function dual(bytes, pages, render, report = () => {}, options = {}) {
  const checkpoint = exportCheckpoint(options)
  checkExport(options)
  async function print(html) {
    await checkpoint()
    const result = await render(html)
    checkExport(options)
    return result
  }
  const source = await PDFDocument.load(bytes, { updateMetadata: false })
  await checkpoint()
  const originals = source.getPages(),
    total = originals.length
  if (!Array.isArray(pages) || !total || pages.length !== total) {
    throw Error('Source and translation page counts differ / 译文与原件页数不一致')
  }
  const byNum = new Map(pages.map((p) => [p.num, p]))
  const records = originals.map((_, i) => validate(byNum.get(i + 1), i + 1))
  const empty = records.filter((p) => !p.blocks.length)
  if (empty.length && (!options.allowUntranslated || empty.length === records.length))
    throw Error('Run OCR on pages without text before exporting. / 请先对无文字的页面执行识别。')
  const alignedPages = empty.length ? null : await aligned(source, records, print)
  await checkpoint()
  if (!alignedPages && options.pdf) {
    const { mappedEdition } = await import('./facsimile.js')
    const matched = await mappedEdition(source, records, options.pdf, print, report, options)
    if (matched) return matched
  }
  if (!alignedPages)
    throw new Error(
      'Cannot place translations safely on these pages. Your original and translations are kept. / 无法在原页安全放置译文，已保留原文和译段。',
    )
  const result = await PDFDocument.create()
  result.setCreator('PaperViz')
  result.setProducer('PaperViz')
  result.setTitle('PaperViz · 双语对照 / Parallel reading')
  const font = await result.embedFont(StandardFonts.Helvetica)
  const boxes = originals.map(geometry)
  for (const p of originals) if (!p.node.Contents()) p.pushOperators()
  const left = await result.embedPages(
    originals,
    boxes.map((b) => b.bounds),
  )
  for (let start = 0; start < total; start += 24) {
    await checkpoint()
    const right = await result.embedPages(alignedPages.slice(start, start + 24))
    for (let i = 0; i < right.length; i++) {
      const n = start + i
      const box = boxes[n],
        tr = right[i]
      const height = Math.max(box.height, tr.height)
      const p = result.addPage([box.width + tr.width + 1, height])
      p.drawPage(left[n], {
        x: box.left,
        y: height - box.height + box.bottom,
        rotate: degrees(-box.turn),
      })
      p.drawPage(tr, { x: box.width + 1, y: height - tr.height })
      p.drawLine({
        start: { x: box.width + 0.5, y: 0 },
        end: { x: box.width + 0.5, y: height },
        thickness: 0.65,
        color: rgb(0.8, 0.75, 0.67),
      })
      p.drawText('PaperViz    /    p. ' + (n + 1), {
        font,
        size: 8,
        color: rgb(0.47, 0.36, 0.29),
        x: box.width + 44,
        y: height - tr.height + 5,
      })
    }
    options.progress?.(Math.min(total, start + 24), total)
  }
  await checkpoint()
  const output = await result.save()
  checkExport(options)
  report('aligned')
  return output
}
