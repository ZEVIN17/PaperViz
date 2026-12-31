'use strict'
const { createHash, randomUUID } = require('node:crypto')
const { editionLabels } = require('./edition-labels.cjs')
const { locator } = require('./excerpt.cjs')
const { entries } = require('./entries.cjs')
const html = (value) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

function checked(store, hit) {
  const { paper, page, match } = hit || {}
  if (
    typeof paper !== 'string' ||
    !/^[a-f0-9]{64}$/.test(paper) ||
    !Number.isSafeInteger(page) ||
    page < 1 ||
    typeof match !== 'string' ||
    !match.trim() ||
    match.length > 180 ||
    !match.isWellFormed() ||
    match.includes('\0')
  )
    throw Error('Invalid passage / 引文格式无效')
  const doc = store.item(paper)
  if (!doc || doc.deleted) throw Error('Source removed from library / 原文已移除，请先恢复论文')
  const row = store.db.prepare('SELECT body,layout FROM pages WHERE paper=? AND num=?').get(paper, page)
  const blocks = row && JSON.parse(row.layout).blocks
  const exact = row && locator(match, true)(row.body, blocks)
  if (!exact || Object.keys(exact).some((k) => exact[k] !== hit[k]))
    throw Error('Source changed. Select again. / 原文已变，请重新选段')
  const excerpt = exact.left + exact.match + exact.right
  const y = blocks[exact.block]?.y
  return {
    paper,
    page,
    match,
    excerpt,
    title: doc.title,
    subtitle: doc.subtitle,
    block: exact.block,
    y: Number.isFinite(y) && y >= 0 && y <= 1 ? y : 0,
    key: JSON.stringify([paper, page, exact.block, excerpt]),
  }
}
function quote({ paper, page, y, block, match, excerpt }, index, title) {
  const link = 'paperviz://open/' + paper + '?page=' + page + '&amp;text=' + encodeURIComponent(match)
  return (
    '<p><strong>' +
    (index ? 'B' : 'A') +
    ' · ' +
    html(title) +
    '</strong></p>' +
    '<blockquote>' +
    html(excerpt) +
    ' <a contenteditable="false" data-page="' +
    page +
    '" data-block="' +
    block +
    '" data-y="' +
    y +
    '" href="' +
    link +
    '">p. ' +
    page +
    '</a></blockquote>'
  )
}
function short(s) {
  const chars = Array.from(s.trim().replace(/\s+/g, ' '))
  return chars.length <= 25 ? chars.join('') : chars.slice(0, 24).join('') + '…'
}

function savePair(store, { hits, lang }) {
  if (!Array.isArray(hits) || hits.length !== 2) throw Error('Select two passages / 请选择两段原文')
  return store.tx(() => {
    const pair = hits.map((hit) => checked(store, hit))
    if (pair[0].key === pair[1].key) throw Error('Choose two distinct excerpts / 两段原文相同，请另选一段')
    const signature = JSON.stringify(pair.map((hit) => hit.key).sort())
    const pairKey = createHash('sha256').update(signature).digest('hex')
    const id = 'pair-' + pairKey
    const owners = [...new Set(pair.map((hit) => hit.paper))]
    for (const owner of owners) {
      const old = entries(store.db, owner, 'note', id)
      if (!old) continue
      if (old.pairKey !== pairKey || typeof old.html !== 'string')
        throw Error('Another note has this identifier / 便笺编号已占用')
      if (old.deletedAt || old.archived)
        throw Error('Restore the saved note first / 请先从归档或已删除中恢复对读便笺')
      // Never rewrite thoughts, change paper links, topics or ordering on a retry.
      return { id, owner, created: false }
    }
    const [a, b] = pair
    // Use current library metadata, never a title or edition supplied in the hit.
    const labels = editionLabels(pair)
    const compact = (hit) =>
      short(
        a.title === b.title && a.paper !== b.paper ? labels.edition(hit) || hit.title : labels.heading(hit),
      )
    const terms = [...new Set(pair.map((hit) => short(hit.match)))]
    const title =
      terms.join(' ↔ ') +
      (terms.length === 1
        ? ' · ' + compact(a) + ' ↔ ' + (a.paper === b.paper ? 'p. ' + b.page : compact(b))
        : '')
    const time = Date.now()
    store.save(a.paper, 'note', id, {
      id,
      pairKey,
      stamp: randomUUID(),
      title,
      topic: lang === 'zh' ? '跨篇对读' : 'Comparisons',
      linkedPapers: owners.slice(1),
      createdAt: time,
      updatedAt: time,
      html: pair.map((hit, i) => quote(hit, i, labels.heading(hit))).join('') + '<p><br></p>',
    })
    return { id, owner: a.paper, created: true }
  })
}
// Check all excerpts before the renderer is allowed to copy any of them.
// No note is created. Return only the current attribution for each match.
function citationLabels(store, { hits }) {
  if (!Array.isArray(hits) || ![1, 2].includes(hits.length)) throw Error('Select one or two passages')
  return hits.map((hit) => {
    const { title, subtitle } = checked(store, hit)
    return { title, subtitle }
  })
}
module.exports = { savePair, citationLabels }
