'use strict'
// Synthetic papers for the sync layer only. Every run writes a fresh temporary
// vault. No inference, parsing, network or renderer timing enters these numbers.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { setTimeout: sleep } = require('node:timers/promises')
const { Store } = require('../../desktop/store.cjs')
const { createMirror } = require('../../desktop/connect/mirror.cjs')

async function run() {
  const n = 300
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pv-mirror-load-')))
  const vault = path.join(dir, 'Research')
  fs.mkdirSync(vault)
  const store = new Store(path.join(dir, 'Library'))
  const state = { vault }
  const service = createMirror({
    root: dir,
    store,
    config: () => state,
    set: (patch) => Object.assign(state, patch),
  })
  const sample = '<p>Research evidence. ' + 'A sample passage with a stable result. '.repeat(100) + '</p>'
  const ids = []
  const results = {
    time: new Date().toISOString(),
    node: process.version,
    device: os.cpus()[0].model,
    platform: os.platform(),
    papers: n,
    chars: sample.length,
    counts: {},
    ms: {},
  }
  try {
    for (let i = 0; i < n; i++) {
      const { id } = store.importPDF(
        Buffer.from('%PDF-1.4 synthetic sync fixture ' + i),
        'Example ' + i + '.pdf',
      )
      ids.push(id)
      store.save(id, 'note', 'n', { html: sample })
    }
    await service.enable({ allow: true, vault, zh: false })
    let start = performance.now()
    const first = await service.sync()
    results.ms.initial = performance.now() - start
    assert.equal(first.written, n)
    const files = ids.map((id) => path.join(vault, service.paperStatus(id).note))
    const times = files.map((f) => fs.statSync(f, { bigint: true }).mtimeNs)
    const measure = async (label, count, op) => {
      const times = []
      for (let i = 0; i < count; i++) {
        const start = performance.now()
        await op(i)
        times.push(+(performance.now() - start).toFixed(2))
      }
      results.ms[label] = times
    }
    await measure('unchangedFullScan', 4, async () => {
      const next = await service.sync()
      assert.equal(next.written, 0)
      assert.equal(next.unchanged, n)
    })
    const paper = ids[149]
    await measure('onePaper', 20, async (i) => {
      store.save(paper, 'note', 'n', { html: sample + '<p>Revision ' + i + '</p>' })
      service.changed('save', { kind: 'note', paper })
      const next = await service.sync(false)
      assert.equal(next.written, 1)
      assert(fs.readFileSync(files[149], 'utf8').includes('Revision ' + i))
    })
    service.changed('save', { kind: 'note', paper })
    await service.sync(false)
    results.counts.afterUnchangedNotification = service.paperStatus(paper).state
    const cpu = process.cpuUsage()
    await sleep(3500)
    const idle = process.cpuUsage(cpu)
    results.ms.observerCpuAfterLastWrite = (idle.user + idle.system) / 1000
    const changed = files.filter((f, i) => fs.statSync(f, { bigint: true }).mtimeNs !== times[i])
    results.counts.changedFiles = changed.length
    assert.deepEqual(changed, [files[149]])
    results.counts.finalFileCount = fs.readdirSync(path.join(vault, 'PaperViz/Notes')).length
    assert.equal(results.counts.finalFileCount, n)
    results.counts.storedVersions = (await service.request('review', { paper })).versions.length
    assert.equal(results.counts.storedVersions, 3)
    console.log(JSON.stringify(results, null, 2))
  } finally {
    service.stop()
    store.close()
    await sleep(100)
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
