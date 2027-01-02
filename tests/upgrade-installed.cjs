'use strict'
// Both historical DMGs and the candidate must already be copied to isolated
// install folders. The profile is always new and the only input PDF is CC0.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { hash } = require('node:crypto')
const { DatabaseSync } = require('node:sqlite')
const { _electron } = require('playwright')
const candidate = require('../package.json').version
const bytes = fs.readFileSync('sample/The-Reading-Gap.pdf')
const id = hash('sha256', bytes)
const collection = {
  key: 'ROOT0001',
  name: 'PaperViz',
  parent: '',
  server: 'local-test',
  user: 7,
  pending: false,
}
const output = 'release/upgrade.json'
const report = { candidate, platform: process.platform, arch: process.arch, isolated: true, passes: [] }
async function run(from) {
  const home = fs.realpathSync.native(fs.mkdtempSync(path.resolve('tmp/upgrade-')))
  const entry = path.join(home, 'connections', 'providers.json')
  const dbPath = path.join(home, 'Library', 'library.sqlite')
  const syncPath = path.join(home, 'connections', 'zotero-sync.json')
  const ptr = () => fs.statSync(dbPath, { bigint: true })
  const identity = () => {
    const s = ptr()
    return [s.dev, s.ino, s.birthtimeNs].join('/')
  }
  const logs = []
  const use = async (executablePath, version, fn) => {
    const app = await _electron.launch({
      executablePath: path.resolve(executablePath),
      args: [],
      env: { ...process.env, PV_HOME: home, PV_LANG: 'en' },
    })
    try {
      const page = await app.firstWindow()
      await page.context().setOffline(true)
      const actual = await app.evaluate(({ app }) => ({
        packaged: app.isPackaged,
        version: app.getVersion(),
        dir: app.getPath('userData'),
      }))
      assert.equal(actual.packaged, true)
      assert.equal(actual.version, version)
      assert.equal(fs.realpathSync(actual.dir), home)
      await page.locator('.app').waitFor()
      const api = (op, data = {}) => page.evaluate(([op, d]) => window.pv.call(op, d), [op, data])
      await fn(api, page)
      logs.push(actual.version)
    } finally {
      await app.close()
    }
  }
  const original =
    process.env['PV_PREVIOUS_' + from.replace('.', '')] ||
    'tmp/prior-' + from + '/PaperViz.app/Contents/MacOS/PaperViz'
  const binary = process.env.PV_APP
  assert(binary, 'Set PV_APP to the installed candidate')
  const records = {
    note: { title: 'Evidence', html: '<p>Five seconds</p>', createdAt: 4 },
    marks: { items: [{ id: 'mark', text: 'comprehension', page: 3, rects: [] }] },
    chat: { title: 'Check', messages: [{ role: 'user', content: 'What changed?' }], draft: 'Check p.3' },
    tr: { pages: { 3: { body: '理解力' } }, model: 'fixture' },
    revision: { html: '<p>Earlier</p>', note: 'note' },
    history: { text: 'comparison' },
  }
  let vault, noteFile
  await use(original, from + '.0', async (api, page) => {
    await page.locator('[data-skip-setup]').click()
    await page.locator('.pv-welcome').waitFor({ state: 'hidden' })
    await api('setting', { key: 'prefs', value: { introduced: true, lang: 'zh', theme: 'dark', font: 16 } })
    await api('setting', { key: 'folders', value: [{ id: 'demo', name: 'Comparison', color: '#406354' }] })
    const book = await page.evaluate(
      (b) =>
        window.pv.call('import', {
          name: 'test.pdf',
          bytes: Uint8Array.from(atob(b), (c) => c.charCodeAt(0)),
          folder: 'demo',
        }),
      bytes.toString('base64'),
    )
    assert.equal(book.id, id)
    await api('patch', {
      id,
      patch: {
        title: 'Practice',
        metadata: {
          page: 3,
          scale: 1.25,
          zotero: { key: 'PDF00001', parent: 'BOOK0001', server: collection.server, sha256: id },
        },
      },
    })
    for (const [kind, value] of Object.entries(records))
      await api('save', { paper: id, kind, id: kind, value })
    const plan = (await api('connect.workspacePlans')).options[0]
    assert(plan.root.startsWith(home + path.sep))
    vault = (
      await api('connect.workspaceEnable', { allow: true, layout: 'flat', ticket: plan.ticket, zh: false })
    ).vault
    const info = (await api('connect.mirrorSync')).items.find((i) => i.paper === id)
    assert.equal(info.state, 'synced')
    noteFile = path.join(vault, info.note)
    await api('connect.save', {
      provider: 'local',
      local: { base: 'http://127.0.0.1:11434/v1', model: 'offline-test' },
    })
  })
  const before = identity()
  fs.appendFileSync(noteFile, '\nPreserve this reflection.\n')
  // Synthetic relationship and inactive authorization. No user, service
  // or key is consulted. The source app itself wrote all library records.
  const providers = JSON.parse(fs.readFileSync(entry))
  providers.collection = collection
  fs.writeFileSync(entry, JSON.stringify(providers))
  if (from === '0.6') {
    const scope = hash(
      'sha256',
      JSON.stringify([
        path.dirname(dbPath),
        before,
        collection.user,
        collection.server,
        collection.key,
        collection.parent,
      ]),
    )
    fs.writeFileSync(syncPath, JSON.stringify({ id: scope, paused: true, folders: true }))
  }
  function snapshot() {
    const db = new DatabaseSync(dbPath, { readOnly: true })
    try {
      assert.equal(db.prepare('PRAGMA quick_check').get().quick_check, 'ok')
      return Object.fromEntries(
        ['papers', 'settings', 'records', 'drafts', 'pages'].map((table) => [
          table,
          hash('sha256', JSON.stringify(db.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all())),
        ]),
      )
    } finally {
      db.close()
    }
  }
  const stored = snapshot()
  const grants = fs.readFileSync(entry)
  const setup = require('./setup-installed.cjs').setup(binary, home, 'zh')
  assert.equal(setup.library, 'preserved')
  assert.deepEqual(fs.readFileSync(entry), grants)
  assert.equal(identity(), before)
  assert.deepEqual(snapshot(), stored)
  for (let n = 0; n < 2; n++) {
    await use(binary, candidate, async (api, page) => {
      assert.equal(await page.locator('.pv-welcome, .pv-first-letter').count(), 0)
      const init = await api('init'),
        book = init.papers.find((p) => p.id === id)
      assert.equal(init.prefs.lang, 'zh')
      assert.equal(init.prefs.theme, 'dark')
      assert.equal(book.metadata.page, 3)
      assert.equal(book.metadata.zotero.key, 'PDF00001')
      assert.equal(book.metadata.folder, 'demo')
      const all = await api('records', { id })
      for (const [kind, value] of Object.entries(records))
        assert.deepEqual(all[kind][0], { ...value, id: kind })
      const cfg = await api('connect.status')
      assert.equal(cfg.local.model, 'offline-test')
      assert.equal(cfg.vault, vault)
      assert(cfg.mirror)
      assert.deepEqual(cfg.collection, collection)
      if (from === '0.6')
        assert.equal((await api('connect.zoteroSync', { action: 'status' })).phase, 'paused')
      assert.equal((await api('connect.mirrorSync')).items.find((i) => i.paper === id).state, 'synced')
      assert(fs.readFileSync(noteFile, 'utf8').endsWith('Preserve this reflection.\n'))
      assert.equal(
        hash('sha256', fs.readFileSync(path.join(home, 'Library', 'originals', id + '.pdf'))),
        id,
      )
    })
    assert.equal(identity(), before)
    assert.deepEqual(snapshot(), stored)
  }
  const result = {
    from,
    launches: logs,
    unchangedTables: Object.keys(stored),
    original: id,
    recordTypes: Object.keys(records),
    libraryIdentity: true,
    defaultSetupPreserved: true,
    mirrorAndReflections: true,
    simulatedZotero: from === '0.6' ? 'link and paused grant' : 'link',
    passed: true,
  }
  report.passes.push(result)
  console.log('PASS', from, '→', candidate, '× 2')
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 })
}
;(async () => {
  fs.mkdirSync('release', { recursive: true })
  fs.mkdirSync('tmp', { recursive: true })
  for (const v of ['0.5', '0.6']) await run(v)
  fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n')
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
