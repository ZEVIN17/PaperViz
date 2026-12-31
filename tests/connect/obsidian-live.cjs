'use strict'
// No registration or persistent changes to an existing vault. Use a separate, disposable profile.
const { openPractice, practiceOnly } = require('../practice.cjs')
const fs = require('node:fs')
const { createInterface } = require('node:readline/promises')
const path = require('node:path')
const assert = require('node:assert/strict')
const { spawn, spawnSync, execFileSync } = require('node:child_process')
const { once } = require('node:events')
const { setTimeout: sleep } = require('node:timers/promises')
const { install } = require('./install.cjs')
const incomingOnly = process.argv.includes('--incoming')
const writeReport = (file, report) =>
  fs.writeFileSync(path.join(__dirname, '../../docs/connect', file), JSON.stringify(report, null, 2) + '\n')
async function test({ launch, root, home, sha256 }) {
  const fixture = fs.realpathSync(root)
  const vault = path.join(fixture, '研究记录 ' + require('node:crypto').randomBytes(3).toString('hex'))
  const profile = path.join(fixture, 'Library/Application Support/obsidian')
  const appDir = '/Applications/Obsidian.app'
  const exe = appDir + '/Contents/MacOS/Obsidian'
  const note = path.join(vault, '对照实验（第 1 版）.md')
  if (!incomingOnly && spawnSync('pgrep', ['-x', 'Obsidian']).status !== 1)
    throw new Error('Skipped: existing Obsidian instance.')
  if (!incomingOnly) {
    assert(fs.existsSync(exe))
    assert(
      process.stdin.isTTY,
      'Use an interactive terminal for GUI review or --incoming for PaperViz only.',
    )
  }
  fs.mkdirSync(profile, { recursive: true })
  fs.mkdirSync(vault, { recursive: true })
  fs.writeFileSync(note, 'My own words.\n')
  fs.writeFileSync(
    path.join(profile, 'obsidian.json'),
    JSON.stringify({
      vaults: { '130b4a26324b9258': { path: vault, ts: Date.now(), open: true } },
      updateDisabled: true,
    }),
  )
  const env = {
    HOME: fixture,
    CFFIXED_USER_HOME: fixture,
    USER: process.env.USER,
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    TMPDIR: process.env.TMPDIR,
    LANG: process.env.LANG || 'en_US.UTF-8',
  }
  // HOME and Chromium's profile all live under the fixture.
  // Electron uses its own process sandbox. Do not disable it or stack a second sandbox.
  const { app, p } = await launch()
  const api = (op, data) => p.evaluate(([op, data]) => window.pv.call(op, data), [op, data])
  await openPractice(p)
  await p.locator('.page[data-ready=true]').first().waitFor()
  const { id } = practiceOnly((await api('list')).papers)
  await app.evaluate(
    ({ dialog }, files) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [files.shift()] })
    },
    [vault, note],
  )
  await api('connect.vault')
  await api('connect.note')
  const data = {
    paper: id,
    id: 'fixture',
    title: 'The Reading Gap',
    body: 'An independent check of Table 1.',
    page: 3,
    text: 'The mean difference is 6 seconds.',
  }
  const change = await api('connect.preview', data)
  await api('connect.write', { ticket: change.ticket })
  const md = fs.readFileSync(note, 'utf8')
  const url = md.match(/paperviz:\/\/open\/[^)\r\n]+/)[0]
  assert(md.startsWith('My own words.'))
  const testInbound = async (report) => {
    assert.equal(await p.locator('.pageNav input[aria-label="Page"]').inputValue(), '1')
    // Send the exact URL through Launch Services, targeting only the staged app.
    const application = path.join(root, 'Applications/PaperViz.app')
    execFileSync('/usr/bin/open', ['-g', '-a', application, '--env', 'PV_HOME=' + home, '-u', url])
    for (let i = 0; i < 25 && !report.incoming; i++) {
      await sleep(250)
      report.incoming = (await p.locator('.pageNav input[aria-label="Page"]').inputValue()) === '3'
    }
    assert(report.incoming, 'PaperViz did not navigate to page 3.')
    report.boundary =
      'Native OS dispatch with explicit app target. No system-wide default URL handler change. No simulated click in the third-party editor.'
  }
  if (incomingOnly) {
    // Exercise exactly the shipped adapter with a recording shell. Never dispatch
    // an obsidian:// URL to the user's running editor. Compare the decoded path
    // with the actual note written by the packaged application above.
    const archive = path.join(root, 'Applications/PaperViz.app/Contents/Resources/app.asar')
    const shipped = require('@electron/asar').extractFile(archive, 'desktop/connect/vault.cjs')
    assert(shipped.equals(fs.readFileSync(path.join(__dirname, '../../desktop/connect/vault.cjs'))))
    const { createVault } = require('../../desktop/connect/vault.cjs')
    const outgoing = []
    const adapter = createVault({
      config: () => ({ vault }),
      electron: { shell: { openExternal: async (u) => outgoing.push(u) } },
    })
    await adapter.open({ note: change.note })
    assert.equal(outgoing.length, 1)
    const target = new URL(outgoing[0])
    assert.equal(target.protocol, 'obsidian:')
    assert.equal(target.hostname, 'open')
    assert.deepEqual([...target.searchParams], [['path', note]])
    assert.equal(fs.readFileSync(target.searchParams.get('path'), 'utf8'), md)
    await assert.rejects(() => adapter.open({ note: '../escape.md' }))
    assert.equal(outgoing.length, 1)
    assert.equal((await api('connect.preview', data)).changed, false)
    const next = await api('connect.preview', { ...data, body: 'Changed after initial export.' })
    fs.appendFileSync(note, 'My own changes.\n')
    await assert.rejects(() => api('connect.write', { ticket: next.ticket }))
    assert.equal(fs.readFileSync(note, 'utf8'), md + 'My own changes.\n')
    const record = {
      recordedAt: new Date().toISOString(),
      dmg: sha256,
      markdown: 'Existing note preserved, exact citation URI extracted from the managed block.',
      outgoing: null,
      outboundAdapter: {
        exactShippedBytes: true,
        recordingShell: true,
        scheme: target.protocol,
        onlyExpectedNote: true,
        directoryEscapeDenied: true,
      },
      incremental: { unchangedDetected: true, externalEditPreserved: true },
      thirdPartyUI: 'Unverified. No editor was launched or inspected in this test.',
      incoming: false,
    }
    await testInbound(record)
    writeReport('obsidian-incoming.json', record)
    console.log('The exported URI opened page 3. No third-party GUI launched.')
    return
  }
  const review = createInterface({ input: process.stdin, output: process.stdout })
  const abort = AbortSignal.timeout(220000)
  const ask = (question) => review.question(question + ' ', { signal: abort })
  const child = spawn(
    exe,
    [
      '--user-data-dir=' + profile,
      '--disable-background-networking',
      '--disable-gpu',
      '--force-renderer-accessibility',
    ],
    {
      env,
      cwd: fixture,
      stdio: 'ignore',
    },
  )
  const report = {
    recordedAt: new Date().toISOString(),
    dmg: sha256,
    fixture: 'Temporary Chinese vault and note',
    isolation: 'Temporary HOME, CFFIXED_USER_HOME and --user-data-dir. Visual review only',
    nativeFileDialogs: 'automated',
    outgoing: false,
    inspection:
      'Require the visible title of the isolated window. No private vault or application state read.',
    incoming: false,
  }
  try {
    const running = () =>
      assert(
        child.exitCode == null && !child.signalCode,
        'Isolated instance exited. Do not open another Obsidian window.',
      )
    await sleep(4800)
    running()
    console.log(
      'Isolated fixture started. Inspect its window only. Stop if the temporary vault is not visible.',
    )
    const visible = await ask(
      'Type the name of the temporary vault exactly as displayed to dispatch the note URI. Otherwise enter skip.',
    )
    if (visible.normalize('NFC') !== path.basename(vault)) {
      console.log('Stopped. Cannot verify the isolated vault.')
      report.outgoing = null
      report.incoming = null
      report.reason = 'Isolated vault title unavailable. No URI dispatched.'
      writeReport('obsidian-gui.json', report)
      process.exitCode = 1
      return
    }
    running()
    report.visibleVault = visible
    await api('connect.obsidian', { note: change.note })
    const title = await ask('Read the active note title after dispatch. If no title appears, enter skip.')
    report.outgoing = [path.basename(note, '.md'), path.basename(note)].includes(title.normalize('NFC'))
    if (report.outgoing) report.visibleNote = title
    await testInbound(report)
    writeReport('obsidian-gui.json', report)
    console.log('PaperViz opened the same citation on page 3.')
    assert(report.outgoing, 'Obsidian note display not confirmed.')
  } finally {
    review.close()
    if (child.exitCode == null && !child.signalCode) {
      child.kill()
      await Promise.race([once(child, 'exit'), sleep(2500)])
      if (child.exitCode == null && !child.signalCode) child.kill('SIGKILL')
    }
    fs.rmSync(vault, { recursive: true, force: true })
  }
}
install(test).catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
