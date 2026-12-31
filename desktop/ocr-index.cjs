'use strict'
// Keep the nonselected page text alongside its geometry. Only the active
// variant enters the full text index or crosses IPC as a reading page.
const { randomUUID } = require('node:crypto')
const { isDeepStrictEqual } = require('node:util')
const invalid = '识别数据不完整 · Invalid OCR result'
const stale = '本页已变更，请重新打开论文核对。 · Page changed. Reopen the paper.'
function view(num, body, layout) {
  const { ocrAlternate, ...props } = layout
  return { ...props, num, body }
}
function content({ body, blocks, confidence }) {
  return { body, blocks, ...(Number.isFinite(confidence) ? { confidence } : {}) }
}
function checkPage(page) {
  if (
    !page ||
    typeof page.body !== 'string' ||
    !Array.isArray(page.blocks) ||
    page.blocks.some((b) => !b || typeof b.text !== 'string')
  )
    throw Error(invalid)
}
function change(store, { paper, num, expected, action, result }) {
  if (typeof paper !== 'string' || !/^[0-9a-f]{64}$/.test(paper) || !Number.isSafeInteger(num) || num < 1)
    throw Error(invalid)
  return store.tx(() => {
    const row = store.db
      .prepare(
        'SELECT body,layout FROM pages JOIN papers ON papers.id=pages.paper WHERE paper=? AND num=? AND papers.deleted=0',
      )
      .get(paper, num)
    if (!row || !expected) throw Error(stale)
    const layout = JSON.parse(row.layout)
    const page = view(num, row.body, layout)
    // Use the actual stored projection. An older recognition result must
    // never replace a newer edit even if its text was switched back.
    if (!isDeepStrictEqual(page, JSON.parse(JSON.stringify(expected)))) throw Error(stale)
    checkPage(page)
    const { confidence, body, blocks, ...props } = page
    let active, alternate, ocrActive
    if (action === 'switch') {
      if (!page.ocrVersion || typeof page.ocrActive !== 'boolean') throw Error(stale)
      checkPage(layout.ocrAlternate)
      active = content(layout.ocrAlternate)
      alternate = content(page)
      ocrActive = !page.ocrActive
    } else if (action === 'accept' || action === 'empty') {
      if (action === 'empty' && (page.body.trim() || page.ocrVersion)) throw Error(stale)
      if (
        !result ||
        typeof result.text !== 'string' ||
        !result.text.trim() ||
        !Number.isFinite(result.confidence) ||
        result.confidence < 0 ||
        result.confidence > 100
      )
        throw Error(invalid)
      if (page.ocrActive) checkPage(layout.ocrAlternate)
      alternate = content(page.ocrActive ? layout.ocrAlternate : page)
      ocrActive = true
      active = {
        body: result.text,
        blocks: result.text.split(/\n\n+/).map((text) => ({ text, y: 0 })),
        confidence: result.confidence,
      }
    } else throw Error(invalid)
    const next = { ...props, ...active, ocrActive, ocrVersion: randomUUID() }
    store.index(paper, num, { ...next, ocrAlternate: alternate })
    return next
  })
}
module.exports = { change, view }
