'use strict'
// Allocation observation for manual PDF comparison only. No rendering,
// external I/O, real profile or timers in the comparison under inspection.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { sample, source } = require('./zotero-fixture.cjs')
const { createZotero } = require('../../desktop/connect/zotero.cjs')
async function run() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-compare-storage-'))
  try {
    const { state, electron, request } = source(root)
    const padding = Buffer.alloc(1024 * 1024, 0x20)
    const hash = createHash('sha256').update(sample)
    for (let i = 0; i < 24; i++) {
      fs.appendFileSync(state.copied, padding)
      hash.update(padding)
    }
    const expected = hash.digest('hex')
    const size = fs.statSync(state.copied).size
    state.file.links.enclosure.length = size
    const client = createZotero({ electron, request })
    const selected = await client.reference({
      server: state.server,
      key: state.file.key,
      parent: state.parent.key,
    })
    assert.equal(typeof global.gc, 'function', 'Run with --expose-gc')
    const baseline = process.argv[2] === 'baseline'
    global.gc()
    const before = process.memoryUsage().arrayBuffers
    const result = await client.attachment(selected, undefined, selected, baseline)
    const after = process.memoryUsage().arrayBuffers
    client.disconnect()
    assert.equal(state.picked, 1)
    assert.equal(result.sha256, expected)
    if (baseline) assert.equal(result.bytes.length, size)
    else {
      assert(!result.bytes)
      assert(after - before < size / 4)
    }
    const report = {
      at: new Date(),
      node: process.version,
      fixture: 'The-Reading-Gap plus 24 MiB PDF trailer whitespace',
      hash: expected,
      bytes: size,
      notes:
        'Immediate change in arrayBuffers after hashing, with pre-measurement GC. No peak RSS or timing claim.',
      nativePicks: state.picked,
      returnedPDFBytes: result.bytes?.length || 0,
      arrayBufferDelta: after - before,
      passed: true,
    }
    console.log(report)
    const out = path.resolve(__dirname, '../../evidence/nightly/references')
    fs.mkdirSync(out, { recursive: true })
    fs.writeFileSync(
      path.join(out, 'file-' + (baseline ? 'whole' : 'after') + '.json'),
      JSON.stringify(report, null, 2) + '\n',
    )
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
