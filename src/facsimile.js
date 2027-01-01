import {
  PDFArray,
  PDFDocument,
  PDFName,
  PDFHexString,
  PDFObjectCopier,
  PDFPage,
  StandardFonts,
  rgb,
} from 'pdf-lib'
import { pageGeometry, equivalent } from './page-geometry.js'
import { removeInk } from './pdf-ink.js'
import { typeset, typography } from './typeset.js'
import { mapPrintedHan } from './print-text.js'
import { checkExport, exportCheckpoint } from './translation-export.js'

const esc = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const family = (s) => (s.startsWith('"Ping') ? 'ui' : 'serif')
function rowMarkup(layout) {
  let html = ''
  for (const item of layout.items) {
    if (item.kind !== 'placed') continue
    const style = item.style
    html +=
      '<div class="' +
      family(style.family) +
      '" style="color:' +
      style.color +
      ';font-weight:' +
      (style.bold ? 600 : 400) +
      ';' +
      (style.italic ? 'font-style:italic;' : '') +
      '">'
    for (const line of item.fragments)
      html +=
        '<span style="left:' +
        line.x.toFixed(3) +
        'pt;top:' +
        line.top.toFixed(3) +
        'pt;font-size:' +
        line.size.toFixed(3) +
        'pt;' +
        (line.compress === 1 ? '' : 'transform:scaleX(' + line.compress.toFixed(5) + ')') +
        '">' +
        esc(line.text) +
        '</span>'
    html += '</div>'
  }
  return html
}
const shape = (p) => [p.getWidth(), p.getHeight()]
function sheetStyle(width, height) {
  return (
    '<style>@page{size:' +
    width +
    'pt ' +
    height +
    'pt;margin:0}html,body{padding:0;margin:0}body{line-height:1}section{position:relative;height:' +
    (height - 1) +
    'pt}section+section{break-before:page}span{position:absolute;white-space:pre;transform-origin:left top}.serif{font-family:"Songti SC","Noto Serif CJK SC","SimSun",Georgia,serif}.ui{font-family:"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",Arial,sans-serif}</style>'
  )
}
function cleanBounds(page) {
  const c = page.getCropBox(),
    m = page.getMediaBox()
  return (
    !page.getRotation().angle &&
    !c.x &&
    !c.y &&
    !m.x &&
    !m.y &&
    c.width === m.width &&
    c.height === m.height &&
    c.width >= 100 &&
    c.height >= 100 &&
    c.width <= 1800 &&
    c.height <= 1800 &&
    !page.node.has(PDFName.of('UserUnit'))
  )
}
function outlineLink(page, x, y, w, h, target, label) {
  const doc = page.doc
  const link = doc.context.obj({
    Type: 'Annot',
    Subtype: 'Link',
    Rect: [x, y, x + w, y + h],
    Border: [0, 0, 0],
    Dest: [target.ref, 'Fit'],
    Contents: PDFHexString.fromText(label),
  })
  page.node.addAnnot(doc.context.register(link))
}
// Preserve the visual page sequence. If a block cannot fit without touching
// other material, leave its original visible and append a linked translation
// after the paper. This mode is deliberately reported separately.
async function addNotes(output, notes, print, font) {
  const style =
    '<style>@page{size:A4;margin:16mm}body{color:#282522;font:12pt/1.58 "Songti SC",Georgia,serif}header,small{color:#92502e;font:10pt Arial}header{padding:8pt 0;border-bottom:1pt solid #eaded0}div{margin:14pt 0}p{margin:4pt 0}i{display:block;font-size:10pt;color:#686058}</style>'
  const first = new Map(),
    queue = []
  // A4 leaves about 500 x 750 pt inside the margins. This is a routing
  // estimate only. The browser still lays out every glyph at full size,
  // and the final page count remains authoritative.
  function lines(value, size) {
    if (value.length > 2200) return Infinity
    const wide = value.replace(/[ -~]/g, '').length
    return Math.ceil(((wide + (value.length - wide) * 0.55) * size) / 490)
  }
  async function renderParts(parts) {
    const grouped = parts.length > 1
    const html = grouped
      ? // Chromium applies the 8px body inset only on the first sheet.
        '<style>body{margin:8px}section+section{break-before:page;padding-top:8px}</style>' +
        parts.map((part) => '<section>' + part.html + '</section>').join('')
      : parts[0].html
    return PDFDocument.load(await print(style + html))
  }
  async function append(parts, attachment) {
    const grouped = parts.length > 1
    // Every section has a nonempty running header and a forced page break.
    // If even one spans two sheets the page-to-source association is no
    // longer inferable. Discard the group and print each source separately.
    if (grouped && attachment.getPageCount() !== parts.length) {
      for (let i = 0; i < parts.length; i += 2)
        await attach(parts.slice(i, i + 2).map((part) => [part]))
      return
    }
    mapPrintedHan(attachment)
    const pages = await output.copyPages(attachment, attachment.getPageIndices())
    if (!pages.length) throw Error('Missing translation notes / 译注页面缺失')
    for (const [i, p] of pages.entries()) {
      const { num } = grouped ? parts[i] : parts[0]
      const host = output.getPage(num - 1)
      output.addPage(p)
      if (!first.has(num)) first.set(num, p)
      p.drawText('Return to p. ' + num, { font, size: 9, x: 46, y: 21, color: rgb(0.53, 0.29, 0.15) })
      outlineLink(p, 40, 14, 110, 18, host, 'Return to page ' + num)
    }
  }
  // Separate print views can finish out of order. Only the writer mutates
  // the PDF, and it still attaches pages and links in strict source order.
  // Wait for both views to be disposed even if one print fails or is cancelled.
  async function attach(jobs) {
    const results = await Promise.allSettled(jobs.map(renderParts))
    const failure = results.find((r) => r.status === 'rejected')
    if (failure) throw failure.reason
    for (const [i, parts] of jobs.entries()) await append(parts, results[i].value)
  }
  const pending = []
  async function enqueue(parts) {
    // A single exceptionally long section may span many printed sheets.
    if (parts.length === 1 && parts[0].html.length > 32000) {
      if (pending.length) await attach(pending.splice(0))
      await attach([parts])
      return
    }
    pending.push(parts)
    if (pending.length === 2) await attach(pending.splice(0))
  }
  for (const [num, items] of notes) {
    if (!items.length) continue
    for (let i = 0; i < items.length;) {
      let html = '<header>PaperViz · p. ' + num + ' &nbsp; 译注 / Translation notes</header>'
      let height = 30
      while (i < items.length && html.length < 60000) {
        const item = items[i++]
        height += 30 + 16 * lines(item.block.text, 10) + 19 * lines(item.value, 12)
        html +=
          '<div><small>p. ' +
          num +
          ' · § ' +
          (item.index + 1) +
          '</small><i>' +
          esc(item.block.text) +
          '</i><p>' +
          esc(item.value) +
          '</p></div>'
      }
      const separate = html.length > 2200 || height > 720
      if (queue.length && (queue.length >= 12 || separate)) await enqueue(queue.splice(0))
      if (separate) await enqueue([{ num, html }])
      else queue.push({ num, html })
    }
  }
  if (queue.length) await enqueue(queue)
  if (pending.length) await attach(pending)
  for (const [num, destination] of first) {
    const host = output.getPage(num - 1)
    const text = 'p. ' + num + '   /   Notes +' + notes.get(num).length,
      x = host.getWidth() / 2 + 9
    host.drawText(text, { font, size: 7, x, y: 4, color: rgb(0.53, 0.29, 0.15) })
    outlineLink(host, x - 3, 0, 118, 14, destination, text)
  }
}
// A Form XObject draws the media box, contents and resource dictionary.
// Copying whole page trees also follows annotation links to other pages
// and used to embed a new set of fonts and images per translated page.
// Share the immutable resources within this export. removeInk forks any
// changed Form and dictionaries before the two panes are embedded.
function paintPages(source, output) {
  const { copy } = PDFObjectCopier.for(source.context, output.context)
  return (page) => {
    const node = page.node.clone(output.context)
    for (const key of node.keys()) if (key !== PDFName.of('Type')) node.delete(key)
    node.set(PDFName.of('MediaBox'), copy(page.node.MediaBox()))
    const resources = page.node.Resources()
    if (resources) node.set(PDFName.of('Resources'), copy(resources).clone())
    const key = PDFName.of('Contents')
    const contents = page.node.Contents()
    const pane = PDFPage.of(node, output.context.nextRef(), output)
    if (!contents) pane.pushOperators()
    // These streams are inputs to the embedder. Registering them would
    // also save an unreferenced duplicate in the finished document.
    // Give each pane its own array for pdf-lib's graphics-state guards.
    else if (contents instanceof PDFArray)
      node.set(key, output.context.obj(contents.asArray().map((ref) => copy(source.context.lookup(ref)))))
    else node.set(key, copy(contents))
    return pane
  }
}

export async function mappedEdition(source, records, pdf, print, report, options = {}) {
  const checkpoint = exportCheckpoint(options)
  checkExport(options)
  const { OPS } = options.ops ? { OPS: options.ops } : await import('pdfjs-dist')
  const measure = options.measure || typography()
  const output = await PDFDocument.create()
  const font = await output.embedFont(StandardFonts.Helvetica)
  const notes = new Map(),
    stats = {
      pages: records.length,
      sourceOnly: 0,
      placed: 0,
      unchanged: 0,
      notes: 0,
      printed: 0,
      reused: 0,
    }
  const pages = source.getPages()
  if (pages.some((p) => !cleanBounds(p))) return null
  const paintPage = paintPages(source, output)
  let queue = [],
    previous,
    chars = 0
  // Start each print as soon as its batch is known. While the first view
  // prints, prepare the next pages. Only this writer embeds returned sheets.
  const waiting = []
  let failure
  async function finish(count = waiting.length) {
    const pair = waiting.splice(0, count)
    const results = await Promise.all(pair.map((item) => item.printed))
    if (failure) throw failure
    for (const [i, item] of pair.entries()) {
      checkExport(options)
      await item.append(results[i])
    }
  }
  async function flush(last = false) {
    if (!queue.length) return
    await checkpoint()
    // Prepare at most one batch while two earlier views are printing.
    // Join the oldest first so a free slot can start the next print
    // without reordering pages or reusing an unresolved prior plate.
    if (waiting.length === 2) await finish(1)
    // A single oversized sheet can exceed the normal batch budget.
    if (chars > 1100000) {
      if (waiting.length) await finish()
      last = true
    }
    const [{ width, height }] = queue
    // Only the transparent typeset layer may repeat. Its exact markup
    // contains every character, position, font, style and transform. Keep
    // just one prior print batch and never share plates across documents.
    const prior = previous?.width === width && previous.height === height ? previous.plates : null
    const plates = new Map()
    const fresh = []
    for (const { html } of queue) {
      if (!html || plates.has(html)) continue
      // A matching page can still be in flight. Resolve its label only
      // when appending, after the preceding batch has been embedded.
      plates.set(html, null)
      if (!prior?.has(html)) fresh.push(html)
    }
    const batch = queue
    previous = { width, height, plates }
    queue = []
    chars = 0
    async function render() {
      if (!fresh.length) return []
      const content =
        sheetStyle(width, height) + fresh.map((html) => '<section>' + html + '</section>').join('')
      const ink = await PDFDocument.load(await print(content), { updateMetadata: false })
      mapPrintedHan(ink)
      if (
        ink.getPageCount() !== fresh.length ||
        ink
          .getPages()
          .some((p) => Math.abs(p.getWidth() - width) > 2 || Math.abs(p.getHeight() - height) > 2)
      )
        throw Error('Printed geometry differs / 打印布局有偏差')
      for (const p of ink.getPages()) if (!p.node.Contents()) p.pushOperators()
      return ink.getPages()
    }
    async function append(sheets) {
      const labels = sheets.length ? await output.embedPages(sheets) : []
      fresh.forEach((html, i) => plates.set(html, labels[i]))
      for (const [html, label] of plates) if (!label) plates.set(html, prior.get(html))
      stats.printed += fresh.length
      stats.reused += batch.filter((p) => p.html).length - fresh.length
      for (const part of batch) {
        const page = output.addPage([width * 2 + 1, height])
        page.drawPage(part.original)
        page.drawPage(part.art, { x: width + 1 })
        if (part.unreadable) {
          page.drawText('p. ' + (part.index + 1) + '  /  No text layer - untranslated', {
            font,
            size: Math.min(9, (width - 14) / 22),
            x: width + 8,
            y: 5,
            color: rgb(0.53, 0.29, 0.15),
          })
        }
        if (part.html) page.drawPage(plates.get(part.html), { x: width + 1, width, height })
        page.drawLine({
          start: { x: width + 0.5, y: 0 },
          end: { x: width + 0.5, y: height },
          thickness: 0.6,
          color: rgb(0.81, 0.77, 0.7),
        })
      }
    }
    if (failure) throw failure
    // Observe failure immediately, including during the next geometry read.
    const printed = render().catch((error) => {
      failure ??= error || Error('Print failed')
    })
    waiting.push({ printed, append })
    if (last || !fresh.length) await finish()
  }
  try {
    for (const [index, page] of pages.entries()) {
      await checkpoint()
      if (failure) throw failure
      const record = records[index]
      // Copy one page per checkpoint so large exports remain cancellable.
      const original = await output.embedPage(paintPage(page))
      const [width, height] = shape(page)
      let layout,
        art = original,
        html = ''
      const unreadable = !record.blocks.length
      if (!unreadable)
        try {
          const geometry = await pageGeometry(await pdf.getPage(index + 1), OPS)
          layout = typeset(record, geometry, measure)
          if (layout.hidden.size) {
            const copy = paintPage(page)
            removeInk(copy, geometry, layout.hidden, layout.partial, { embedding: true })
            art = await output.embedPage(copy)
            html = rowMarkup(layout)
          }
        } catch {
          layout = null
        }
      if (!layout) {
        stats.sourceOnly++
        art = original
        html = ''
        const unplaced = record.blocks
          .map((block, index) => ({ block, index, value: record.translations[index] }))
          .filter((x) => !equivalent(x.value, x.block.text))
        notes.set(index + 1, unplaced)
        stats.unchanged += record.blocks.length - unplaced.length
      } else {
        notes.set(index + 1, layout.notes)
        stats.placed += layout.items.filter((x) => x.kind === 'placed').length
        stats.unchanged += layout.items.filter((x) => x.kind === 'kept').length
      }
      stats.notes += notes.get(index + 1).length
      const volume = encodeURIComponent(html).length
      if (
        queue.length &&
        (chars + volume > 1100000 ||
          queue.length === 18 ||
          queue[0].width !== width ||
          queue[0].height !== height)
      )
        await flush()
      queue.push({ index, width, height, original, art, html, unreadable })
      chars += volume
      options.progress?.(index + 1, pages.length)
    }
    checkExport(options)
    // A scan may have no safe PDF text operators at all. An explicit OCR
    // annotation export retains all original pages and links to the notes.
    if (
      stats.placed === 0 &&
      stats.notes > 0 &&
      !(options.allowNoteEdition && records.some((record) => record.ocrActive))
    )
      return null
    await flush(true)
  } finally {
    // Native printing cannot be interrupted. Cancellation and layout errors
    // must still wait for any in-flight view to be released.
    if (waiting.length) await Promise.all(waiting.map((item) => item.printed))
  }
  await addNotes(output, notes, print, font)
  await checkpoint()
  output.setTitle(
    stats.notes
      ? 'PaperViz · 双语对照（附译注） / Parallel reading with translation notes'
      : 'PaperViz · 双语对照 / Parallel reading',
  )
  output.setCreator('PaperViz')
  // Keep serializer yield points on long papers. The default of 50
  // objects suspends the writer several times per print batch.
  const result = await output.save({ objectsPerTick: 160 })
  checkExport(options)
  report(stats.notes || stats.sourceOnly ? 'annotated' : 'aligned', stats)
  return result
}
