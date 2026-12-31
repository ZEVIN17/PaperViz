// Run only when the guide changes. No renderer or font download on first run.
const { chromium } = require('playwright')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { PDFDocument, PDFName } = require('pdf-lib')
const content = require('./content.cjs')
const assert = require('node:assert/strict')
const root = path.resolve(__dirname, '..')
async function run() {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    fs.mkdirSync(path.join(root, 'tmp/pdfs'), { recursive: true })
    for (const lang of ['zh', 'en']) {
      const title = lang === 'zh' ? 'PaperViz 用户指南' : 'PaperViz User Guide'
      const page = await browser.newPage({ offline: true })
      const body = content(lang)
      const html = path.join(root, 'tmp/pdfs/guide-' + lang + '.html')
      const links = ['newsreader', 'inter', 'noto-sans-sc', 'noto-serif-sc'].map(
        (f) => '<link rel="stylesheet" href="../node_modules/@fontsource-variable/' + f + '/index.css">',
      )
      fs.writeFileSync(
        html,
        `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>${title}</title><base href="${pathToFileURL(__dirname + '/')}">${links.join('')}<link rel="stylesheet" href="layout.css"></head><body>${body.join('')}</body></html>`,
      )
      await page.goto(pathToFileURL(html).href)
      await page.emulateMedia({ media: 'print' })
      const review = await page.evaluate(async () => {
        // A base URL would turn fragment links into absolute file URLs.
        document.querySelectorAll('a').forEach((a) => (a.href = location.href + a.getAttribute('href')))
        await document.fonts.ready
        if (Array.from(document.images).some((i) => !i.complete || !i.naturalWidth))
          throw Error('Missing screen')
        return Array.from(document.querySelectorAll('section')).map((s) => ({
          id: s.id,
          gap: Math.round(
            s.querySelector('footer').getBoundingClientRect().top -
              s.querySelector('main').getBoundingClientRect().bottom,
          ),
          overflow: s.scrollWidth - s.clientWidth,
        }))
      })
      console.log(lang, review.map((r) => r.id + ' ' + r.gap).join(', '))
      assert(
        review.every((r) => r.gap >= 8 && !r.overflow),
        'Check print overflow',
      )
      const pdf = await PDFDocument.load(
        await page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true, outline: true }),
        { updateMetadata: false },
      )
      assert.equal(pdf.getPageCount(), body.length)
      pdf.setTitle(title)
      pdf.setAuthor('PaperViz')
      pdf.setCreator('PaperViz Community')
      pdf.setProducer('PaperViz Community')
      const date = new Date(Date.UTC(2026, 11, 29))
      pdf.setCreationDate(date)
      pdf.setModificationDate(date)
      pdf.setLanguage(lang === 'zh' ? 'zh-CN' : 'en')
      const pages = pdf.getPages()
      const annotations = pages[0].node.Annots().asArray()
      assert.equal(annotations.length, pages.length - 1)
      for (const ref of annotations) {
        const link = pdf.context.lookup(ref)
        const action = link.lookup(PDFName.of('A'))
        const target = action
          .lookup(PDFName.of('URI'))
          .decodeText()
          .match(/#p(\d+)$/)
        assert(target && pages[+target[1] - 1])
        // Chrome emits local file actions for TOC links. Replace the entire
        // action with a native PDF page destination, including indirect data.
        if (link.get(PDFName.of('A')) !== action) pdf.context.delete(link.get(PDFName.of('A')))
        link.delete(PDFName.of('A'))
        link.set(PDFName.of('Dest'), pdf.context.obj([pages[+target[1] - 1].ref, 'Fit']))
      }
      const buffer = await pdf.save({ useObjectStreams: false })
      assert(!Buffer.from(buffer).includes('file:/'), 'Local URL in PDF')
      fs.writeFileSync(path.join(root, 'sample/PaperViz-Guide-' + lang + '.pdf'), buffer)
      await page.close()
    }
  } finally {
    await browser.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
