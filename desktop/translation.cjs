'use strict'
// A batch is acknowledged only after its source rows and the previous version
// match in one SQLite transaction. Keep tr/all readable by older clients.
const { isDeepStrictEqual } = require('node:util')
const valid = require('./record-id.cjs')
const own = (v, k) => Object.prototype.hasOwnProperty.call(v, k)
const object = (v) => v && typeof v === 'object' && !Array.isArray(v)
const key = /^(?:zh|en)-([1-9]\d{0,8})-(0|[1-9]\d{0,8})$/
const stale = '译文已更新，请重新打开论文 · Translation changed. Reopen the paper.'
function check(ok, message = 'Invalid translation edit / 译文更新无效') {
  if (!ok) throw Error(message)
}
const changed = '原文已变化，请重新打开论文 · Source changed. Reopen the paper.'

// Never overwrite the selectable original with an OCR interpretation.
// A re-recognition can have different text at the same page and ordinal.
// Only modified OCR keys need to load their associated earlier variants.
// Re-read the row inside every transaction. Only skip parsing when its
// complete serialized value still matches the last small page in this DB.
const layouts = new WeakMap()
function bindSources(db, paper, base, delta) {
  const lookup = db.prepare('SELECT layout FROM pages WHERE paper=? AND num=?')
  const pages = new Map()
  let prior
  for (const [id, source] of Object.entries(delta.sources)) {
    const [, page, index] = key.exec(id)
    if (!pages.has(page)) {
      const row = lookup.get(paper, Number(page))
      const last = layouts.get(db)
      if (row && last?.paper === paper && last.page === page && last.raw === row.layout)
        pages.set(page, last.parsed)
      else {
        const parsed = row && JSON.parse(row.layout)
        pages.set(page, parsed)
        if (row && typeof row.layout === 'string' && row.layout.length <= 262144)
          layouts.set(db, { paper, page, raw: row.layout, parsed })
      }
    }
    const layout = pages.get(page)
    check(
      layout?.blocks?.[index]?.text === source && layout?.ocrVersion === delta.editions?.[page],
      changed,
    )
    if (!layout.ocrActive) continue
    prior ??= base
      ? JSON.parse(db.prepare('SELECT value FROM records WHERE rowid=?').get(base.rowid).value)
      : {}
    const variants = prior.variants?.[id] ?? []
    check(Array.isArray(variants) && variants.every((v) => typeof v?.source === 'string'))
    const entry = variants.find((v) => v.source === source) || { source }
    if (delta.items) {
      entry.text = delta.items[id]
      delete delta.items[id]
    } else {
      entry.high = delta.high[id]
      delete delta.high[id]
    }
    ;(delta.variants ??= {})[id] = [...variants.filter((v) => v.source !== source), entry]
    delete delta.sources[id]
  }
  if (delta.high) delete delta.sources
  delete delta.editions
}
function change(store, { paper, value, stamp, expected, original }) {
  check(typeof paper === 'string' && /^[a-f0-9]{64}$/.test(paper) && typeof value === 'string')
  check(valid(stamp) && (expected === null || valid(expected)) && stamp !== expected)
  const delta = JSON.parse(value)
  check(
    object(delta) &&
      Object.keys(delta).length &&
      Object.keys(delta).every((k) => ['items', 'sources', 'glossary', 'high', 'editions'].includes(k)),
  )
  if (own(delta, 'glossary')) check(typeof delta.glossary === 'string')
  if (['items', 'high', 'sources', 'editions'].some((k) => own(delta, k))) {
    check(own(delta, 'items') !== own(delta, 'high'))
    const pairs = own(delta, 'items') ? delta.items : delta.high
    check(object(pairs) && object(delta.sources))
    check(Object.keys(pairs).length && Object.keys(pairs).length === Object.keys(delta.sources).length)
    if (own(delta, 'editions')) check(object(delta.editions))
    for (const [id, item] of Object.entries(pairs)) {
      check(key.test(id) && typeof delta.sources[id] === 'string')
      check(
        delta.items
          ? typeof item === 'string' && item.trim()
          : item === 'linked' || typeof item === 'boolean',
      )
    }
  }
  return store.tx(() => {
    const db = store.db
    check(db.prepare('SELECT 1 FROM papers WHERE id=? AND deleted=0').get(paper), stale)
    const base = db
      .prepare(
        "SELECT rowid,json_extract(value,'$.stamp') AS stamp FROM records WHERE paper=? AND kind='tr' AND id='all'",
      )
      .get(paper)
    check((base?.stamp ?? null) === expected, stale)
    if (expected === null) {
      check(Boolean(base) === (typeof original === 'string'), stale)
      if (base) {
        const stored = db.prepare('SELECT value FROM records WHERE rowid=?').get(base.rowid)
        check(isDeepStrictEqual({ ...JSON.parse(stored.value), id: 'all' }, JSON.parse(original)), stale)
      }
    }
    if (delta.sources) bindSources(db, paper, base, delta)
    if (base) {
      db.prepare('UPDATE records SET value=json_patch(value,?),updated=? WHERE rowid=?').run(
        JSON.stringify({ ...delta, stamp }),
        Date.now(),
        base.rowid,
      )
    } else
      store.save(paper, 'tr', 'all', { items: {}, sources: {}, high: {}, glossary: '', ...delta, stamp })
    return { stamp, variants: delta.variants }
  })
}
module.exports = { change }
