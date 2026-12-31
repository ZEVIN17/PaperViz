'use strict'
// macOS only. Reuse the isolated child setup from zotero-live.cjs.
// This scenario starts from previously saved, stale PaperViz references.
// No user profile, default port or direct Zotero database access.
// Fixture creation goes through Zotero Connector. The product uses GET exclusively.
const { spawn, execFileSync } = require('node:child_process')
const { once } = require('node:events')
const { setTimeout: sleep } = require('node:timers/promises')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const net = require('node:net')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { createZotero } = require('../../desktop/connect/zotero.cjs')
const { create } = require('../../desktop/connect/index.cjs')
const { Store } = require('../../desktop/store.cjs')
const { createHash } = require('node:crypto')
const reportFile = path.join(__dirname, '../../evidence/nightly/references/isolated-zotero.json')
async function main() {
  const binary = '/Applications/Zotero.app/Contents/MacOS/zotero'
  assert.ok(fs.existsSync(binary))
  const fixture = fs.readFileSync(path.join(__dirname, '../../sample/The-Reading-Gap.pdf'))
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'paperviz-zotero-')))
  const data = path.join(root, 'library'),
    profile = path.join(root, 'profile')
  const socket = net.createServer()
  socket.listen(0, '127.0.0.1')
  await once(socket, 'listening')
  const port = socket.address().port
  socket.close()
  assert.notEqual(port, 23119)
  fs.mkdirSync(data)
  fs.mkdirSync(profile)
  const prefs = {
    'extensions.zotero.dataDir': data,
    'extensions.zotero.useDataDir': true,
    'extensions.zotero.httpServer.localAPI.enabled': true,
    'extensions.zotero.httpServer.port': port,
    'extensions.zotero.sync.autoSync': false,
    'extensions.zotero.firstRun2': false,
    'extensions.zoteroMacWordIntegration.skipInstallation': true,
    'extensions.zoteroOpenOfficeIntegration.skipInstallation': true,
    'app.update.auto': false,
    'extensions.update.enabled': false,
  }
  fs.writeFileSync(
    path.join(profile, 'user.js'),
    Object.entries(prefs)
      .map(([k, v]) => 'user_pref("' + k + '", ' + JSON.stringify(v) + ');')
      .join('\n'),
  )
  const report = {
    at: new Date(),
    api: '',
    requests: [],
    passed: false,
    fixture: 'The-Reading-Gap.pdf',
    nativePicker: 'Substituted inside a dedicated child profile',
    version: execFileSync(
      '/usr/libexec/PlistBuddy',
      ['-c', 'Print :CFBundleShortVersionString', '/Applications/Zotero.app/Contents/Info.plist'],
      { encoding: 'utf8' },
    ).trim(),
  }
  let store, client
  const child = spawn(binary, ['-no-remote', '-headless', '-profile', profile, '-datadir', data], {
    cwd: root,
    stdio: 'ignore',
    env: { HOME: root, PATH: '/usr/bin:/bin:/usr/sbin:/sbin', TMPDIR: root, MOZ_HEADLESS: '1' },
  })
  const base = 'http://127.0.0.1:' + port
  function verifyIsolated() {
    assert.equal(child.exitCode, null)
    const files = execFileSync('lsof', ['-nP', '-p', String(child.pid)], { encoding: 'utf8' })
    assert.ok(files.includes(data + '/zotero.sqlite'), 'Expected an isolated data directory')
    assert.ok(files.includes(':' + port + ' (LISTEN)'), 'Expected a dedicated local port')
  }
  async function request(url, opts) {
    verifyIsolated()
    if (url.startsWith('http://127.0.0.1:23119/api/')) {
      assert.equal(opts.method, 'GET')
      report.requests.push(
        url
          .replace('http://127.0.0.1:23119/api/', '')
          .split('?')[0]
          .replace(/[A-Z0-9]{8}/g, 'item'),
      )
    } else {
      assert(url.startsWith(base + '/connector/'))
      assert.equal(opts.method, 'POST')
    }
    return fetch(url.replace('http://127.0.0.1:23119', base), opts)
  }
  try {
    let ready = false
    for (let i = 0; i < 50 && !ready; i++) {
      await sleep(500)
      if (child.exitCode != null) throw new Error('Zotero stopped ' + child.exitCode)
      try {
        verifyIsolated()
        ready = true
      } catch {}
    }
    if (!ready) verifyIsolated()
    const electron = {
      dialog: {
        showOpenDialog: async ({ defaultPath }) => {
          assert.ok(
            defaultPath?.startsWith(data + '/storage/'),
            'Attachment must be under the dedicated data directory',
          )
          return { canceled: false, filePaths: [defaultPath] }
        },
      },
    }
    const z = createZotero({ request, electron })
    const api = await z.test()
    report.api = api
    const sessionID = randomUUID()
    async function seed(route, body, headers = {}) {
      const req = await request(base + '/connector/' + route, {
        method: 'POST',
        body,
        headers: {
          'Content-Type': 'application/json',
          'X-Zotero-Connector-API-Version': '3',
          'X-Zotero-Connector-Version': '5.0.999',
          ...headers,
        },
        redirect: 'error',
        signal: AbortSignal.timeout(12000),
      })
      if (req.status !== 201)
        throw new Error(
          'Fixture import ' + route + ': ' + req.status + ' ' + (await req.text()).slice(0, 110),
        )
    }
    const title = 'PaperViz isolated test ' + sessionID
    await seed(
      'saveItems',
      JSON.stringify({
        sessionID,
        uri: 'https://example.org/reading-gap',
        items: [
          {
            id: 1,
            itemType: 'journalArticle',
            title,
            DOI: '10.1234/paperviz-fixture',
            creators: [{ firstName: 'PaperViz', lastName: 'Research', creatorType: 'author' }],
            attachments: [],
          },
        ],
      }),
    )
    const [paper] = await z.search({ q: sessionID })
    assert.equal(paper?.title, title)
    await seed('saveAttachment', fixture, {
      'Content-Type': 'application/pdf',
      'X-Metadata': JSON.stringify({
        sessionID,
        parentItemID: 1,
        title: 'The Reading Gap',
        url: 'https://example.org/reading-gap.pdf',
      }),
    })
    const [file] = await z.attachments({ key: paper.key })
    assert.equal(file.parent, paper.key)
    const dir = path.join(root, 'PaperViz')
    store = new Store(path.join(dir, 'Library'))
    client = create({ store, dir, electron, zoteroRequest: request, send: () => {} })
    const hash = createHash('sha256').update(fixture).digest('hex')
    const before = {
      key: file.key,
      parent: paper.key,
      title: 'Title saved before the correction',
      author: 'PaperViz Research',
      filename: file.filename,
      version: file.version,
      parentVersion: paper.version,
      server: paper.server,
      doi: paper.doi,
      sha256: hash,
      relinked: false,
    }
    const localTitle = 'Reader edited this title locally'
    const { id } = store.importPDF(fixture, 'Isolated copy.pdf', {
      title: localTitle,
      author: before.author,
      manual: true,
      zotero: before,
    })
    store.save(id, 'note', 'local', { html: 'Preserve the local idea' })
    const initial = store.item(id)
    const call = (op, d = {}) => client.invoke('connect.' + op, { paper: id, ...d })
    const start = report.requests.length
    const plan = await call('zoteroCheck')
    report.preview = {
      serverID: !!file.server,
      version: file.version,
      parentVersion: paper.version,
      status: plan.status,
      watch: plan.watch,
      changes: plan.changes,
    }
    report.pathsDuringReview = report.requests.slice(start)
    assert.equal(plan.current.title, title)
    assert(!report.pathsDuringReview.some((x) => x.includes('view')))
    assert.deepEqual(store.item(id), initial)
    assert.equal(plan.eligible.includes('title'), false)
    const verified = await call('zoteroVerify', { ticket: plan.ticket })
    assert(verified.proof && verified.status === 'ready')
    const updated = await call('zoteroApply', { ticket: verified.ticket, desk: true })
    assert.equal(updated.status, 'same')
    const saved = store.item(id)
    assert.equal(saved.title, localTitle)
    assert.equal(saved.metadata.zotero.title, title)
    assert.equal(saved.updated, initial.updated)
    assert.equal(store.records(id).note[0].html, 'Preserve the local idea')
    assert.deepEqual(fixture, store.read(id))
    assert.equal(store.list().papers.length, 1)
    report.result = {
      hash,
      referenceUpdated: true,
      localTitlePreserved: true,
      notePreserved: true,
      originalUnchanged: true,
      siblings: updated.siblings.count,
      paperCount: 1,
      fileProof: verified.proof,
    }
    report.passed = true
  } catch (e) {
    report.error = String(e.message).replaceAll(root, '<temp>').slice(0, 190)
    throw e
  } finally {
    console.log(JSON.stringify(report))
    fs.mkdirSync(path.dirname(reportFile), { recursive: true })
    fs.writeFileSync(reportFile, JSON.stringify(report, null, 2) + '\n')
    client?.close()
    store?.close()
    if (child.exitCode == null && !child.signalCode) {
      child.kill()
      await Promise.race([once(child, 'exit'), sleep(3000)])
      if (child.exitCode == null && !child.signalCode) child.kill('SIGKILL')
    }
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 })
  }
}
main().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
