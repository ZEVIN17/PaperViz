// Prepare the same PDF.js page bodies as the reader, from three pinned CC BY
// originals. No downloads. No access to an application library or its settings.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { readingLines, group } from '../src/structure.js'
import assert from 'node:assert/strict'

export const papers = {
  bert: {
    sha256: '987545ffb087f1ece898142c403a516baeabeb70ce19089397fac6f7db12c3d4',
    count: 16,
    source: 'https://aclanthology.org/N19-1423/',
    authors: 'Devlin, Chang, Lee & Toutanova (2019)',
  },
  bart: {
    sha256: '3562c723fe7bebb8b362533122b3ca5c065037c8e8d67460654cf3740652bb59',
    count: 10,
    source: 'https://aclanthology.org/2020.acl-main.703/',
    authors: 'Lewis et al. (2020)',
  },
  'joss-03021': {
    sha256: '163e1f3a1c502b0cc9005144811a69e03104cf009b75b028cba6dd6b725fef0e',
    count: 4,
    source: 'https://joss.theoj.org/papers/10.21105/joss.03021',
    authors: 'Waskom (2021)',
  },
}

export async function prepare(
  render = new Set(),
  sources = papers,
  directory = process.env.PV_RESEARCH_PAPERS || 'tmp/real-papers',
) {
  const result = {}
  for (const [name, { sha256, count }] of Object.entries(sources)) {
    const bytes = readFileSync(join(directory, name + '.pdf'))
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256)
    const doc = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise
    const pages = []
    try {
      assert.equal(doc.numPages, count)
      for (let num = 1; num <= doc.numPages; num++) {
        const page = await doc.getPage(num)
        const { pageWidth, pageHeight, pageX, pageY } = page.getViewport({ scale: 1 }).rawDims
        const lines = readingLines((await page.getTextContent()).items, pageWidth, pageHeight, pageX, pageY)
        const blocks = group(lines, pageHeight)
        const body = blocks.map((b) => b.text).join('\n')
        assert(body.trim())
        const record = { num, body, blocks: blocks.map((b) => ({ ...b, x: b.x / pageWidth })) }
        if (render.has(name)) {
          const viewport = page.getViewport({ scale: 2 })
          const surface = doc.canvasFactory.create(Math.ceil(viewport.width), Math.ceil(viewport.height))
          try {
            await page.render({ canvas: surface.canvas, canvasContext: surface.context, viewport }).promise
            record.png = surface.canvas.toBuffer('image/png')
          } finally {
            doc.canvasFactory.destroy(surface)
          }
        }
        pages.push(record)
      }
    } finally {
      await doc.loadingTask.destroy()
    }
    result[name] = pages
  }
  return result
}
