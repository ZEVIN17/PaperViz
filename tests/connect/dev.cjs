'use strict'
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { _electron } = require('playwright')
const root = path.resolve(__dirname, '../..')
const installed = process.argv.includes('--installed')
function artifact(file) {
  return installed ? 'installed-' + file : file
}
async function withReader(action, { lang = 'en', fresh = process.argv.includes('--fresh') } = {}) {
  const attach = async (app, p, temp, dmg) => {
    p.setDefaultTimeout(9000)
    await p.locator('.app').waitFor()
    if (
      !installed &&
      !process.argv.includes('--keep-setup') &&
      (await p.locator('[data-skip-setup]').isVisible())
    ) {
      await p.locator('[data-skip-setup]').click()
      await require('../first-welcome.cjs')(p)
      await p.locator('.pv-welcome').waitFor({ state: 'hidden' })
    }
    const click = (name) => p.getByRole('button', { name, exact: true }).first().click()
    const api = (op, data = {}) => p.evaluate(([op, data]) => window.pv.call(op, data), [op, data])
    return action({ app, p, api, click, temp, root, dmg })
  }
  if (installed) {
    const { install } = require('./install.cjs')
    return install(async ({ launch, root: temp, sha256 }) => {
      const { app, p } = await launch(lang)
      return attach(app, p, temp, sha256)
    })
  }
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-check-'))
  const env = { ...process.env, PV_LANG: lang, PV_HOME: path.join(temp, 'Library') }
  delete env.ELECTRON_RUN_AS_NODE
  let app
  try {
    let entry = root
    if (fresh) {
      entry = path.join(temp, 'project')
      fs.mkdirSync(entry)
      for (const rel of [
        'src',
        'desktop',
        'build',
        'integrations',
        'sample',
        'scripts/build.cjs',
        'scripts/desk-preloads.cjs',
        'package.json',
      ])
        fs.cpSync(path.join(root, rel), path.join(entry, rel), { recursive: true })
      fs.symlinkSync(path.join(root, 'node_modules'), path.join(entry, 'node_modules'), 'junction')
      execFileSync(process.execPath, ['scripts/build.cjs'], { cwd: entry, env, stdio: 'inherit' })
    }
    app = await _electron.launch({ args: [entry], env })
    return await attach(app, await app.firstWindow(), temp)
  } finally {
    if (app) await app.close()
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 4 })
  }
}
module.exports = { withReader, installed, artifact }
