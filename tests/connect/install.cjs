'use strict'
// Mount the local candidate read-only. Copy it into an isolated Applications folder.
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { createHash } = require('node:crypto')
const { _electron } = require('playwright')
const version = require('../../package.json').version
async function install(run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-unbox-'))
  const mount = path.join(root, 'volume'),
    target = path.join(root, 'Applications/PaperViz.app')
  const [dmg] = require('../../site/release-assets.cjs').packageNames(version)
  const image = path.join(__dirname, '../../release', dmg)
  const sha256 = createHash('sha256').update(fs.readFileSync(image)).digest('hex')
  const home = path.join(root, 'profile')
  fs.mkdirSync(mount)
  let app
  try {
    execFileSync('hdiutil', ['attach', '-readonly', '-nobrowse', '-mountpoint', mount, image], {
      stdio: 'ignore',
    })
    try {
      execFileSync('ditto', [path.join(mount, 'PaperViz.app'), target])
    } finally {
      execFileSync('hdiutil', ['detach', mount], { stdio: 'ignore' })
    }
    if (process.env.PV_EXPECTED_ASAR) {
      const archive = fs.readFileSync(path.join(target, 'Contents/Resources/app.asar'))
      require('node:assert/strict').equal(
        createHash('sha256').update(archive).digest('hex'),
        process.env.PV_EXPECTED_ASAR,
        'Installed archive changed',
      )
    }
    async function launch(lang = 'en') {
      if (app) await app.close()
      const env = { ...process.env, PV_HOME: home, PV_LANG: lang }
      delete env.ELECTRON_RUN_AS_NODE
      app = await _electron.launch({ executablePath: path.join(target, 'Contents/MacOS/PaperViz'), env })
      const p = await app.firstWindow()
      p.setDefaultTimeout(7000)
      await require('../desktop-window.cjs')(app, p)
      if (!process.argv.includes('--keep-setup') && (await p.locator('[data-skip-setup]').isVisible())) {
        await p.locator('[data-skip-setup]').click()
        await require('../first-welcome.cjs')(p)
        await p.locator('[data-skip-setup]').waitFor({ state: 'hidden' })
        await p.locator('.pv-welcome').waitFor({ state: 'hidden' })
      }
      return { app, p }
    }
    return await run({ launch, root, home, sha256 })
  } finally {
    if (app) await app.close().catch(() => {})
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 4 })
  }
}
module.exports = { install }
