'use strict'
// Reconstruct the prior interactive re-import route in a scratch directory.
// No application data or real network calls. Pin only the historical adapter
// and verify the matching main-process condition before reproducing it here.
const { execFileSync } = require('node:child_process')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { Store } = require('../../desktop/store.cjs')
const { source } = require('./zotero-fixture.cjs')
const previous = '4809c85'
const read = (file) =>
  execFileSync('git', ['show', previous + ':desktop/' + file], { cwd: __dirname, encoding: 'utf8' })
async function run() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-zotero-before-'))
  const store = new Store(path.join(root, 'Library'))
  try {
    const code = read('main.cjs')
    assert(
      code.includes(
        'if(prior && (prior.key!==meta.key || (prior.server && prior.server!==meta.server) || (prior.parent||prior.key)!==(meta.parent||meta.key)))',
      ),
    )
    const adapter = path.join(root, 'before.cjs')
    fs.writeFileSync(adapter, read('connect/zotero.cjs'))
    const stub = source(root)
    const { state } = stub
    const api = require(adapter).createZotero(stub)
    async function importOld() {
      const { bytes, ...meta } = await api.attachment({
        key: state.file.key,
        parent: state.parent.key,
        server: state.server,
      })
      const prior = store.item(meta.sha256)?.metadata?.zotero
      if (
        prior &&
        (prior.key !== meta.key ||
          (prior.server && prior.server !== meta.server) ||
          (prior.parent || prior.key) !== (meta.parent || meta.key))
      )
        throw Error('conflict')
      return store.importPDF(bytes, meta.title + '.pdf', {
        title: meta.title,
        author: meta.author,
        manual: true,
        zotero: meta,
      })
    }
    const first = await importOld()
    const initial = first.metadata.zotero
    state.calls.length = 0
    state.picked = 0
    state.parent.data.DOI = '10.1234/other-item'
    state.parent.data.title = 'Revised reference'
    state.pick = async () => {
      state.parent.data.title = 'Newer revision during file selection'
      return { filePaths: [state.copied] }
    }
    const second = await importOld()
    const inserted = store.item(second.id).metadata.zotero
    assert.deepEqual(state.errors, [])
    assert(second.duplicate && second.id === first.id)
    assert(inserted.doi !== initial.doi && inserted.title !== state.parent.data.title)
    const result = {
      previous,
      at: new Date(),
      mode: 'Reproduced the historical duplicate-import guard on an isolated profile',
      api: Object.keys(api),
      requestsForReimport: state.calls.map((c) => c.resource),
      pickerUses: state.picked,
      version: [initial.version, inserted.version],
      parentVersion: [initial.parentVersion, inserted.parentVersion],
      before: { title: initial.title, doi: initial.doi },
      current: { title: state.parent.data.title, doi: state.parent.data.DOI },
      after: { title: inserted.title, doi: inserted.doi },
      doiReplacedDespiteSameHash: true,
      metadataStaleAtCommit: true,
    }
    const out = path.resolve(__dirname, '../../evidence/nightly/references')
    fs.mkdirSync(out, { recursive: true })
    fs.writeFileSync(path.join(out, 'before.json'), JSON.stringify(result, null, 2) + '\n')
    console.log(result)
  } finally {
    store.close()
    fs.rmSync(root, { recursive: true, force: true })
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
