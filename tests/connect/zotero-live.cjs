'use strict'
// macOS only. All requests use a dedicated child process and a random port.
// The collection probe is read-only. Fixture creation goes through Zotero Connector.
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
    console.log(api)
    if (process.argv.includes('--collection-probe')) {
      const {createCollections}=require('../../desktop/connect/zotero-collections.cjs')
      const probe=createCollections({config:()=>({}), request:(url,opts)=>{
        assert.equal(opts.method,'GET')
        const endpoint = new URL(url)
        assert.equal(endpoint.origin, 'http://127.0.0.1:23119')
        assert.deepEqual(endpoint.pathname.split('/'), ['', 'api', 'users', '0', 'collections'])
        assert(endpoint.search.startsWith('?'))
        return request(url,opts)
      }})
      const plan=await probe.plan()
      const result={recordedAt:new Date().toISOString(),api,isolated:true,library:'fresh profile',collections:plan.items.length,localWrites:plan.canCreate,webOption:plan.webOption,requests:'GET only'}
      const output=path.join(__dirname,'../../evidence/next/connections')
      fs.mkdirSync(output,{recursive:true})
      fs.writeFileSync(path.join(output,'zotero-local.json'),JSON.stringify(result,null,2)+'\n')
      console.log(result)
      return
    }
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
    const imported = await z.attachment({ key: file.key })
    assert.ok(fixture.equals(imported.bytes))
    const report = {
      recordedAt: new Date().toISOString(),
      api,
      isolated: true,
      fixture: 'The-Reading-Gap.pdf',
      attachmentVersion: file.version,
      matchedParent: true,
      hash: imported.sha256,
      identical: true,
      linkScheme: imported.link.split(':')[0],
      nativeDialog: 'substituted for automated confirmation',
    }
    console.log(JSON.stringify(report))
    fs.writeFileSync(
      path.join(__dirname, '../../docs/connect/zotero-live.json'),
      JSON.stringify(report, null, 2) + '\n',
    )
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
  console.error(e.message)
  process.exitCode = 1
})
