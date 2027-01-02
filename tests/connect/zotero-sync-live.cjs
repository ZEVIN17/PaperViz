'use strict'
// macOS only. All requests use a dedicated child process and a random port.
// Test writes only inside a verified, disposable Zotero profile.
const { spawn, execFileSync } = require('node:child_process')
const { once } = require('node:events')
const { setTimeout: sleep } = require('node:timers/promises')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const net = require('node:net')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')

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
  // Seed only a brand new throwaway test profile. Never open or mutate
  // any other profile. The production authorization dialog is tested separately.
  const seeded = !process.argv.includes('--dialog')
  const fake = {
    appName: 'PaperViz isolated test',
    key: randomUUID().replaceAll('-', ''),
    remember: true,
    createdAt: new Date().toISOString(),
  }
  if (seeded)
    fs.writeFileSync(path.join(profile, 'localAPIKeys.json'), JSON.stringify({ keys: [fake] }), {
      flag: 'wx',
      mode: 0o600,
    })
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
  const child = spawn(
    binary,
    ['-no-remote', ...(seeded ? ['-headless'] : []), '-profile', profile, '-datadir', data],
    {
      cwd: root,
      stdio: 'ignore',
      env: { HOME: root, PATH: '/usr/bin:/bin:/usr/sbin:/sbin', TMPDIR: root },
    },
  )
  const base = 'http://127.0.0.1:' + port
  function verifyIsolated() {
    assert.equal(child.exitCode, null)
    const files = execFileSync('lsof', ['-nP', '-p', String(child.pid)], { encoding: 'utf8' })
    assert.ok(files.includes(data + '/zotero.sqlite'), 'Expected an isolated data directory')
    assert.ok(files.includes(':' + port + ' (LISTEN)'), 'Expected a dedicated local port')
  }
  const origin = 'http://127.0.0.1:23119'
  async function request(url, opts) {
    verifyIsolated()
    assert.ok(url.startsWith(origin + '/api/'))
    const response = await fetch(base + url.slice(origin.length), opts)
    console.log(
      opts.method,
      url
        .split('?')[0]
        .replace(origin, '')
        .replace(/uploads\/.+/, 'uploads/…'),
      response.status,
    )
    if (!response.ok) console.log((await response.clone().text()).slice(0, 240))
    if (url.endsWith('/file') && response.status === 200) {
      const value = await response.json()
      if (value.url) {
        assert.ok(value.url.startsWith(base + '/api/local/uploads/'))
        value.url = origin + value.url.slice(base.length)
      }
      return Response.json(value, { headers: response.headers })
    }
    return response
  }
  try {
    for (let n = 0; n < 60; n++) {
      await sleep(500)
      try {
        verifyIsolated()
        break
      } catch {}
    }
    verifyIsolated()
    const h = { 'Zotero-API-Version': '3' }
    const personalLibrary = origin + '/api/users/0'
    const first = await request(personalLibrary + '/collections', { headers: h, method: 'GET' })
    assert.deepEqual(await first.json(), [])
    h['Zotero-Server-ID'] = first.headers.get('Zotero-Server-ID')
    assert.ok(h['Zotero-Server-ID'])
    const auth = seeded
      ? Response.json(fake)
      : await request(origin + '/api/local/authorize', {
          method: 'POST',
          headers: { ...h, 'Content-Type': 'application/json' },
          body: JSON.stringify({ appName: 'PaperViz · Temporary test library' }),
        })
    const grant = await auth.json()
    assert.ok(grant.remember && grant.key, 'Choose Always Allow in the disposable profile')
    const api = async (route, opts = {}) =>
      request(personalLibrary + '/' + route, {
        method: 'GET',
        ...opts,
        headers: { ...h, 'Content-Type': 'application/json', 'Zotero-API-Key': grant.key, ...opts.headers },
      })
    const rootWrite = await api('collections', {
      method: 'POST',
      headers: { 'If-Unmodified-Since-Version': first.headers.get('Last-Modified-Version') },
      body: JSON.stringify([{ name: 'PaperViz', parentCollection: false }]),
    })
    assert.equal(rootWrite.status, 200)
    const rows = await (await api('collections')).json()
    assert.equal(rows.length, 1)
    const collection = {
      name: 'PaperViz',
      key: rows[0].key,
      parent: '',
      server: h['Zotero-Server-ID'],
      user: rows[0].library.id || 0,
      pending: false,
    }
    const { Store } = require('../../desktop/store.cjs')
    const home = path.join(root, 'pv')
    fs.mkdirSync(home)
    const store = new Store(path.join(home, 'Library'))
    const folder = { id: randomUUID(), name: 'Clinical review' }
    store.set('folders', [folder])
    const paper = store.importPDF(fixture, 'fixture.pdf', {
      title: 'A clinical review',
      author: 'Test Author',
      folder: folder.id,
      bibliography: { doi: '10.1234/pv-test', date: '2026', publicationTitle: 'Test Journal' },
    })
    fs.mkdirSync(path.join(data, 'storage'), { recursive: true })
    try {
      const { createSync } = require('../../desktop/connect/zotero-sync.cjs')
      const sessionKey = randomUUID()
      const sync = createSync({
        store,
        config: () => ({ collection }),
        root: home,
        collections: { verify: async () => verifyIsolated() },
        request: (url, opts) =>
          url.endsWith('/local/authorize') ? Response.json(grant, { headers: h }) : request(url, opts),
        electron: {
          safeStorage: {
            isEncryptionAvailable: () => true,
            encryptString: () => Buffer.from(sessionKey),
            decryptString: () => grant.key,
          },
          dialog: { showOpenDialog: async () => ({ filePaths: [path.join(data, 'storage')] }) },
        },
        notify: () => {},
      })
      try {
        let status = await sync.invoke({ action: 'status' })
        if (!status.enabled) {
          status = await sync.invoke({ action: 'preview', folders: true, allow: true })
          assert.equal(status.stats?.new, 1)
          assert.equal(status.phase, 'ready')
          status = await sync.invoke({ action: 'enable', allow: true, ticket: status.ticket })
        } else status = await sync.invoke({ action: 'sync' })
        assert.equal(status.stats?.count, 0, JSON.stringify(status))
        assert.equal(status.phase, 'idle')
        const linked = store.item(paper.id).metadata.zotero
        assert.ok(linked?.key)
        const remote = await (await api('items/' + linked.key)).json()
        assert.deepEqual(
          fixture,
          fs.readFileSync(path.join(data, 'storage', linked.key, remote.data.filename)),
        )
        const item = await (await api('items/' + linked.parent)).json()
        assert.equal(item.data.itemType, 'journalArticle')
        assert.equal(item.data.DOI, '10.1234/pv-test')
        assert.equal(item.data.publicationTitle, 'Test Journal')
        assert.equal(item.data.date, '2026')
        const again = await sync.invoke({ action: 'sync' })
        assert.equal(again.stats.reuse, 1)
        assert.equal(again.stats.issues.length, 0)
        assert.equal((await (await api('items')).json()).length, 2)
        console.log('Verified on live Zotero: exact PDF, parent, folder and repeat sync.')
        const otherHome = path.join(root, 'second')
        fs.mkdirSync(otherHome)
        const other = new Store(path.join(otherHome, 'Library'))
        const second = createSync({
          store: other,
          config: () => ({ collection }),
          root: otherHome,
          collections: { verify: async () => verifyIsolated() },
          request: (url, opts) =>
            url.endsWith('/local/authorize') ? Response.json(grant, { headers: h }) : request(url, opts),
          electron: {
            safeStorage: {
              isEncryptionAvailable: () => true,
              encryptString: () => Buffer.from(sessionKey),
              decryptString: () => grant.key,
            },
            dialog: { showOpenDialog: async () => ({ filePaths: [path.join(data, 'storage')] }) },
          },
          notify: () => {},
        })
        try {
          const preview = await second.invoke({ action: 'preview', folders: true, allow: true })
          assert.equal(preview.stats.pull, 1, JSON.stringify(preview))
          assert.equal(other.list().papers.length, 0)
          const incoming = await second.invoke({ action: 'enable', ticket: preview.ticket, allow: true })
          assert.equal(incoming.stats?.pull, 1, JSON.stringify(incoming))
          assert.deepEqual(other.read(paper.id), fixture)
          assert.equal(other.get('folders')[0].name, folder.name)
          assert.equal(other.item(paper.id).metadata.zotero.doi, '10.1234/pv-test')
          console.log('Verified reverse import and folder on a second desktop library')
          store.patch(paper.id, { title: 'Updated title', metadata: { manual: true } })
          const push = await sync.invoke({ action: 'sync' })
          assert.equal(push.phase, 'idle', JSON.stringify(push))
          assert.equal((await (await api('items/' + linked.parent)).json()).data.title, 'Updated title')
          const pull = await second.invoke({ action: 'sync' })
          assert.equal(pull.phase, 'idle', JSON.stringify(pull))
          if (pull.stats.issues.length) {
            assert.equal(pull.stats.issues[0].code, 'metadata')
            await second.invoke({ action: 'resolve', ticket: pull.stats.issues[0].ticket, choice: 'pull' })
          }
          assert.equal(other.item(paper.id).title, 'Updated title')
          const before = other.item(paper.id)
          other.patch(paper.id, { deleted: 1 })
          await second.invoke({ action: 'sync' })
          assert.equal(other.item(paper.id).deleted, 1)
          assert.equal((await (await api('items')).json()).length, 2)
          assert.deepEqual(store.read(before.id), fixture)
          console.log('Verified independent deletion and cross-library metadata updates')
          await sync.invoke({ action: 'stop' })
          const managedPlan = await sync.invoke({
            action: 'preview',
            allow: true,
            folders: true,
            mode: 'manage',
            range: 'collection',
            shareNotes: true,
            deletions: true,
          })
          assert.equal(managedPlan.phase, 'ready', JSON.stringify(managedPlan))
          const managed = await sync.invoke({
            action: 'enable',
            allow: true,
            manage: true,
            ticket: managedPlan.ticket,
          })
          assert.equal(managed.phase, 'idle', JSON.stringify(managed))
          const checkManaged = async () => {
            const result = await sync.invoke({ action: 'sync' })
            assert.equal(result.phase, 'idle', JSON.stringify(result))
            assert.equal(result.stats.count, 0, JSON.stringify(result.stats))
          }
          store.index(paper.id, 1, {
            pdfBox: [0, 0, 612, 792],
            pdfRotation: 0,
            body: 'Example',
            blocks: [],
          })
          store.save(paper.id, 'note', 'test-note', { title: 'Evidence', html: '<p>Verified evidence</p>' })
          store.save(paper.id, 'marks', 'all', {
            items: [
              {
                id: 'm',
                page: 1,
                text: 'The Reading Gap',
                rects: [{ page: 1, x: 0.1, y: 0.16, w: 0.15, h: 0.022 }],
              },
            ],
          })
          await checkManaged()
          const after = await (await api('items')).json()
          const note = after.find((r) => r.data.itemType === 'note')
          assert.match(note.data.note, /Verified evidence/)
          const annotation = after.find((r) => r.data.itemType === 'annotation')
          assert.equal(annotation.data.annotationText, 'The Reading Gap')
          assert.equal(annotation.data.parentItem, linked.key)
          const metadata = await (
            await api('items?itemType=-annotation&itemType=-note&format=versions')
          ).json()
          assert(!metadata[note.key] && !metadata[annotation.key], JSON.stringify(metadata))
          store.save(paper.id, 'note', 'test-note', { title: 'Evidence', html: '<p>Revised</p>' })
          await checkManaged()
          assert.match((await (await api('items/' + note.key)).json()).data.note, /Revised/)
          console.log('Verified managed note, edit and native PDF annotation in isolated Zotero')
          store.organize([paper.id], 'trash')
          await checkManaged()
          assert.ok((await (await api('items/' + linked.parent + '?includeTrashed=1')).json()).data.deleted)
          store.organize([paper.id], 'restore')
          await checkManaged()
          assert.ok(!(await (await api('items/' + linked.parent)).json()).data.deleted)
          assert.deepEqual(store.read(paper.id), fixture)
          await checkManaged()
          assert.equal((await (await api('items')).json()).length, 4)
          console.log('Verified trash and restore without erasing original PDF')
          const trashedRemote = await (await api('items/' + linked.parent)).json()
          assert.equal(
            (
              await api('items/' + linked.parent, {
                method: 'PATCH',
                headers: { 'If-Unmodified-Since-Version': trashedRemote.version },
                body: JSON.stringify({ deleted: 1 }),
              })
            ).status,
            204,
          )
          await checkManaged()
          assert.ok(store.item(paper.id).deleted)
          const trashEntry = await (await api('items/' + linked.parent + '?includeTrashed=1')).json()
          assert.equal(
            (
              await api('items/' + linked.parent, {
                method: 'PATCH',
                headers: { 'If-Unmodified-Since-Version': trashEntry.version },
                body: JSON.stringify({ deleted: 0 }),
              })
            ).status,
            204,
          )
          await checkManaged()
          assert.equal(store.item(paper.id).deleted, 0)
          console.log('Verified trash and restore from isolated Zotero back to the desk')
          const existing = await (await api('items/' + linked.parent)).json()
          const removal = await api('items/' + linked.parent, {
            method: 'PATCH',
            headers: { 'If-Unmodified-Since-Version': existing.version },
            body: JSON.stringify({ collections: [] }),
          })
          assert.equal(removal.status, 204)
          const detached = await sync.invoke({ action: 'sync' })
          assert.equal(detached.stats.issues[0].code, 'removed')
          assert.deepEqual((await (await api('items/' + linked.parent)).json()).data.collections, [])
          assert.deepEqual(store.read(before.id), fixture)
          console.log('Verified collection removal does not resurrect membership')
        } finally {
          second.close()
          other.close()
        }
      } finally {
        sync.close()
      }
    } finally {
      store.close()
    }
  } finally {
    if (child.exitCode == null && !child.signalCode) {
      child.kill()
      await Promise.race([once(child, 'exit'), sleep(3000)])
      if (child.exitCode == null && !child.signalCode) child.kill('SIGKILL')
    }
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 })
  }
}
main().catch((e) => {
  console.error(e.stack)
  process.exitCode = 1
})
