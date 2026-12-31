import {mapPrintedHan} from './print-text.js'
// Preserve vector artwork and unchanged labels on simple, separately placed
// text lines. Unsupported operators, fonts, multi-line groups, overflows,
// rotation or mismatched text are handled by the general operator mapper.
import { PDFArray, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from 'pdf-lib'
const compact = (s) => s.trim().replace(/\s+/g, ' ')
const token =
  /\s+|%[^\r\n]*|\((?:[^()\\]|\\[()\\])*\)|<[0-9a-fA-F]*>|\/[a-zA-Z0-9._+-]+|[-+]?\d*\.?\d+|[a-zA-Z*]+/y
const ordinary = new Set(
  'q Q w J j M i m l c v y h re S s f F f* B B* b b* n G g RG rg K k BT ET Tf TL T*'.split(' '),
)
const check = (ok) => {
  if (!ok) throw Error('Require a general page mapping')
}
const safe = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
function literal(s) {
  const v = s.startsWith('(')
    ? s.slice(1, -1).replace(/\\([()\\])/g, '$1')
    : s.slice(1, -1).replace(/../g, (a) => String.fromCharCode(parseInt(a, 16)))
  check(/^[\x20-\x7e]*$/.test(v))
  return compact(v)
}
export function project(content, page, width, height, measure) {
  check(content.length < 1000000 && page.blocks.length > 0 && page.blocks.length <= 400)
  let offset = 0,
    cut = 0,
    stream = '',
    html = '',
    i = 0,
    args = [],
    matrix = null,
    inText = false
  while (offset < content.length) {
    token.lastIndex = offset
    const match = token.exec(content)
    check(match)
    const word = match[0],
      start = offset
    offset += word.length
    if (/^[\s%]/.test(word)) continue
    if (!/^[a-zA-Z*]/.test(word)) {
      args.push({ word, start })
      check(args.length <= 8)
      continue
    }
    if (word === 'Tm' || word === 'cm') {
      const m = args.map((v) => Number(v.word))
      check(m.length === 6 && m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1)
      if (word === 'cm') check(m[4] === 0 && m[5] === 0)
      else matrix = m
    } else if (word === 'Tj') {
      check(inText && matrix && args.length === 1 && /^[<(]/.test(args[0].word))
      const b = page.blocks[i],
        tr = page.translations[i++]
      check(b && tr?.trim() && literal(args[0].word) === compact(b.text))
      const x = b.x * width,
        baseline = b.bottom * height,
        font = (b.bottom - b.y) * height
      check(
        font >= 7.5 &&
          font <= 42 &&
          Math.abs(matrix[4] - x) < 1 &&
          Math.abs(matrix[5] + baseline - height) < 1,
      )
      matrix = null
      if (compact(tr) !== compact(b.text)) {
        check(!/[\r\n]/.test(tr) && x >= 0 && baseline <= height - 10 && baseline >= font)
        let end = width - 4
        for (const other of page.blocks)
          if (other.x > b.x && other.y < b.bottom && other.bottom > b.y)
            end = Math.min(end, other.x * width - 3)
        const maxWidth = Math.min(
          end - x,
          Number.isFinite(b.endX) ? b.endX - x + 2 : measure(b.text) * font * 1.05,
        )
        const size = Math.min(font, (maxWidth / measure(tr)) * 0.975)
        check(Number.isFinite(size) && size >= Math.max(7.5, 0.84 * font))
        html +=
          '<span style="left:' +
          x +
          'pt;top:' +
          (baseline - 0.864 * size) +
          'pt;font-size:' +
          size +
          'pt">' +
          safe(tr) +
          '</span>'
        stream += content.slice(cut, args[0].start) + '() Tj'
        cut = offset
      }
    } else {
      check(ordinary.has(word))
      if (word === 'BT') {
        check(!inText)
        inText = true
        matrix = null
      }
      if (word === 'ET') {
        check(inText)
        inText = false
        matrix = null
      }
    }
    args = []
  }
  check(i === page.blocks.length && !inText && !args.length)
  return { stream: stream + content.slice(cut), html }
}
const family = '"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",Arial,sans-serif'
export async function aligned(source, pages, print) {
  if (typeof document === 'undefined' || pages.length > 64) return null
  const refs = source.getPages(),
    { width, height } = refs[0].getSize()
  const ctx = document.createElement('canvas').getContext('2d')
  ctx.font = '100px ' + family
  const measure = (s) => ctx.measureText(s).width / 100
  let edition, html
  try {
    check(width > 200 && height > 200 && width < 1600 && height < 1600)
    const projections = refs.map((p, i) => {
      const box = p.getCropBox(),
        media = p.getMediaBox()
      check(
        !box.x &&
          !box.y &&
          !media.x &&
          !media.y &&
          box.width === width &&
          box.height === height &&
          !p.getRotation().angle &&
          !p.node.has(PDFName.of('UserUnit')) &&
          !p.node.Annots()?.size(),
      )
      const c = p.node.Contents()
      const raw = c instanceof PDFArray ? c.size() === 1 && c.lookup(0) : c
      check(raw instanceof PDFRawStream && raw.contents.length < 1000000)
      const decoded = decodePDFRawStream(raw).decode()
      check(decoded.length < 1000000 && decoded.every((c) => c < 128))
      return project(new TextDecoder().decode(decoded), pages[i], width, height, measure)
    })
    html =
      '<style>@page{size:' +
      width +
      'pt ' +
      height +
      'pt;margin:0}html,body{margin:0;padding:0}section{position:relative;height:' +
      (height - 1) +
      'pt}section+section{break-before:page}span{position:absolute;line-height:1;white-space:pre;font-family:' +
      family +
      ';color:#18242a}</style>' +
      projections.map((p) => '<section>' + p.html + '</section>').join('')
    check(encodeURIComponent(html).length < 1000000 && projections.some((p) => p.html))
    edition = await PDFDocument.create()
    const copies = await edition.copyPages(
      source,
      refs.map((_, i) => i),
    )
    for (const [i, p] of copies.entries()) {
      p.node.set(
        PDFName.of('Contents'),
        edition.context.register(edition.context.flateStream(projections[i].stream)),
      )
      edition.addPage(p)
    }
  } catch {
    return null
  }
  const ink = await PDFDocument.load(await print(html), { updateMetadata: false })
  mapPrintedHan(ink)
  if (ink.getPageCount() !== pages.length) return null
  const output = await PDFDocument.create()
  const labels = await output.embedPages(ink.getPages()),
    art = await output.embedPages(edition.getPages())
  for (const [i, label] of labels.entries()) {
    if (Math.abs(label.width - width) > 2 || Math.abs(label.height - height) > 2) return null
    const p = output.addPage([width, height])
    p.drawPage(label, { width, height })
    p.drawPage(art[i])
  }
  await output.flush()
  return output.getPages()
}
