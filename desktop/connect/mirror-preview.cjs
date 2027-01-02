'use strict'
// No vault path, mirror ledger, credentials or network providers are
// available to the preview. Its input is the reader's local database.
const { Worker, workerData, parentPort } = require('node:worker_threads')
const { DatabaseSync } = require('node:sqlite')
const path = require('node:path')
const { sliceText } = require('../slice-text.cjs')

function inspect(db, { paper, zh, layout }) {
  const { snapshot, render, nameOf, isPaper } = require('./reading-note.cjs')
  let links
  function generated(id) {
    const archived = new Set()
    const data = snapshot(db, id, archived, layout)
    if (!data || ((!layout || data.guide) && !data.notes.length && !data.marks.length)) return null
    if (links?.has(id)) data.related = links.get(id)
    const { ids, assets, body } = render(data, nameOf(data), zh)
    if ((!layout || data.guide) && !ids.length) return null
    const notes = ids.filter((name) => name.startsWith('note:'))
    const row = {
      id,
      title: sliceText(String(data.title || ''), 0, 220),
      notes: notes.length,
      archived: notes.filter((name) => archived.has(name.slice(5))).length,
      marks: data.marks.length,
      images: assets.size,
    }
    return { row, body }
  }
  db.exec('BEGIN')
  try {
    if (layout) links = require('./related-notes.cjs').relatedNotes(db)
    if (paper != null) {
      if (!isPaper(paper)) throw Error('Invalid paper')
      const result = generated(paper)
      if (!result) return null
      const body = sliceText(result.body, 0, 20000)
      return { ...result.row, body, shortened: body.length !== result.body.length }
    }
    const rows = [],
      failed = []
    const live = db.prepare(
      layout
        ? 'SELECT id FROM papers WHERE deleted=0 ORDER BY updated DESC,id'
        : `SELECT p.id FROM papers p WHERE p.deleted=0 AND
      EXISTS (SELECT 1 FROM records r WHERE r.paper=p.id AND r.kind IN ('note','marks'))
      ORDER BY p.updated DESC,p.id`,
    )
    const totals = { notes: 0, archived: 0, marks: 0 }
    for (const { id } of live.iterate()) {
      try {
        const active = generated(id)
        if (!active) continue
        rows.push(active.row)
        for (const key in totals) totals[key] += active.row[key]
      } catch {
        // Corrupt images must not make a partial count look complete.
        failed.push(id)
      }
    }
    return { rows, totals, failed }
  } finally {
    db.exec('COMMIT')
  }
}

function service(root) {
  let active
  function stop(request) {
    if (!active || (request !== undefined && request !== active.request)) return
    const last = active
    active = null
    last.done({ cancelled: true })
    last.worker.terminate().catch(() => {})
  }
  function run({ request, paper, zh, layout }) {
    if (typeof request !== 'string' || !request || request.length > 100) throw Error('Invalid request')
    stop()
    const worker = new Worker(__filename, {
      workerData: {
        feature: 'mirror-preview',
        file: path.join(root, 'library.sqlite'),
        paper,
        zh: zh === true,
        layout: ['flat', 'topic'].includes(layout) ? layout : undefined,
      },
    })
    return new Promise((resolve, reject) => {
      active = { request, worker, done: resolve }
      const settle = (complete, value) => {
        if (active?.worker !== worker) return
        active = null
        complete(value)
      }
      worker.once('message', (result) => settle(resolve, result))
      worker.once('error', () => settle(reject, Error('Preview unavailable')))
      worker.once('exit', () => settle(reject, Error('Preview closed')))
    })
  }
  return { run, stop }
}
if (workerData?.feature === 'mirror-preview') {
  const db = new DatabaseSync(workerData.file, { readOnly: true })
  try {
    db.exec('PRAGMA busy_timeout=1500')
    parentPort.postMessage(inspect(db, workerData))
  } finally {
    db.close()
  }
}
module.exports = { inspect, service }
