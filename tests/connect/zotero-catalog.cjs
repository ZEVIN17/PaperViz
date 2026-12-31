'use strict'
// A deterministic metadata-only fixture. No Zotero process or PDF I/O.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { DatabaseSync } = require('node:sqlite')
const { Store } = require('../../desktop/store.cjs')
const { createReferences } = require('../../desktop/connect/zotero-references.cjs')
const { hash } = require('./zotero-fixture.cjs')
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-catalog-'))
const store = new Store(path.join(root, 'Store'))
const references = createReferences({ store, config: () => ({}), client: { disconnect() {} } })
const out = path.join(__dirname, '../../evidence/nightly/references')
const id = (i) => hash('synthetic ' + i)
const primary = id(1)
const repeated = '10.1234/Reading-Sources'
const rows = 5000
function populate() {
  const put = store.db.prepare('INSERT INTO papers VALUES(?,?,?,?,?,?,?)')
  store.tx(() => {
    for (let i = 1; i <= rows; i++) {
      const dut = String(i).padStart(6, '0')
      const title = i === 3 ? 'Read by Zoë · 材料复核' : '实验记录 · Paper ' + i
      const author = 'A. Reader, H. Lin, L. Chen, Q. Li, B. Wu, R. Zhang, V. Turing'
      const ref = {
        key: 'AT' + dut,
        parent: 'PR' + dut,
        version: 0,
        parentVersion: 0,
        server: 'instanceX',
        author,
        title,
        filename: title + '.pdf',
        citationKey: 'Writer2026z' + dut,
        sha256: id(i),
        doi: i <= 7 ? repeated : '10.1234/unique-' + dut,
        added: '2026-10-23T14:11:32Z',
        parentAdded: '2026-10-23T14:11:00Z',
        fileModified: '2026-10-24T14:11:32Z',
        fileSize: 900100,
      }
      const metadata = {
        page: i % 12,
        anchor: { text: 'A page anchor is deliberately outside the search scope. '.repeat(9) },
      }
      if (i % 5) metadata.zotero = ref
      put.run(id(i), title, author, '', i % 19 ? 0 : 1, JSON.stringify(metadata), i)
    }
  })
}
const report = {
  at: new Date(),
  sqlite: process.versions.sqlite,
  node: process.version,
  rows,
  source: hash(fs.readFileSync(path.join(__dirname, '../../desktop/connect/zotero-links.cjs'))),
  ms: {},
  assertions: [],
}
function measure(name, fn, check) {
  if (process.argv[2] === 'baseline') references.reset()
  const start = performance.now()
  const value = fn()
  report.ms[name] = +(performance.now() - start).toFixed(3)
  assert(check(value), name)
  report.assertions.push(name)
  return value
}
try {
  populate()
  const list = (q) => references.overview(q)
  const current = measure(
    'first page',
    () => list({}),
    (r) => r.total === 3789 && r.items.length === 20,
  )
  measure(
    'second page',
    () => list({ start: 20 }),
    (r) => r.items.length === 20 && !r.items.some((a) => current.items.find((b) => a.id === b.id)),
  )
  measure(
    'unicode search',
    () => list({ q: 'ZOË · 材料' }),
    (r) => r.count === 1 && r.items[0].id === id(3),
  )
  measure(
    'exact citation key',
    () => list({ q: 'Writer2026z000001' }),
    (r) => r.count === 1 && r.items[0].id === primary,
  )
  measure(
    'private metadata excluded',
    () => list({ q: 'outside the search scope' }),
    (r) => r.count === 0,
  )
  measure(
    'related copies',
    () => references.detail({ paper: primary }),
    (r) => r.siblings.count === 5 && r.siblings.items.every((x) => x.reason === 'doi'),
  )
  const edit = new DatabaseSync(path.join(store.root, 'library.sqlite'))
  try {
    edit.prepare("UPDATE papers SET title='External desk change' WHERE id=?").run(primary)
    measure(
      'outside edit',
      () => list({ q: 'external desk change' }),
      (r) => r.count === 1 && r.items[0].id === primary,
    )
  } finally {
    edit.close()
  }
  store.patch(primary, { deleted: 1 })
  measure(
    'trash after search',
    () => list({ q: 'external desk change' }),
    (r) => r.count === 0 && r.total === 3788,
  )
  report.listed = current.total
  report.passed = true
  fs.mkdirSync(out, { recursive: true })
  fs.writeFileSync(
    path.join(out, 'catalog-' + (process.argv[2] === 'baseline' ? 'uncached' : 'after') + '.json'),
    JSON.stringify(report, null, 2) + '\n',
  )
  console.log(report)
} finally {
  references.close()
  store.close()
  fs.rmSync(root, { recursive: true, force: true })
}
