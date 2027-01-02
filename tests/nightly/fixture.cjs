// Own every profile, only use synthetic or public fixtures. Never open the default library.
const { _electron } = require('playwright')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const root = path.resolve(__dirname, '../..')
const binary = process.env.PV_APP
async function launch({ home, lang = 'zh', width = 1360, height = 840, entry = root, skip = true } = {}) {
  fs.mkdirSync(path.join(root, 'tmp/nightly'), { recursive: true })
  home ||= fs.mkdtempSync(path.join(root, 'tmp/nightly/user-'))
  const app = await _electron.launch({
    ...(binary ? { executablePath: path.resolve(binary), args: [] } : { args: [entry] }),
    env: { ...process.env, PV_HOME: home, PV_LANG: lang },
  })
  try {
    const p = await app.firstWindow({ timeout: 15000 })
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push('Unexpected network')
    })
    await p.context().setOffline(true)
    p.setDefaultTimeout(9000)
    const runtime = await app.evaluate(
      ({ app, BrowserWindow }, [w, h]) => {
        BrowserWindow.getAllWindows()[0].setContentSize(w, h)
        return { version: app.getVersion(), packaged: app.isPackaged, electron: process.versions.electron }
      },
      [width, height],
    )
    assert.equal(runtime.packaged, !!binary)
    await p.locator('.app').waitFor()
    if (skip && (await p.locator('[data-skip-setup]').isVisible())) {
      await p.locator('[data-skip-setup]').click()
      await require('../first-welcome.cjs')(p)
    }
    if (skip) await p.locator(".pv-welcome").waitFor({ state: "hidden" })
    const api = (op, data = {}) => p.evaluate(([op, data]) => window.pv.call(op, data), [op, data])
    const btn = (name) => p.getByRole('button', { name, exact: true }).first()
    const click = (name) => btn(name).click()
    const tool = async (key) => {
      const toggle = p.locator('[data-tool="' + key + '"]')
      if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click()
    }
    const ready = async (n = 1) => p.locator('.page[data-page="' + n + '"][data-ready=true]').waitFor()
    const shot = async (file, el = p) => {
      await p.evaluate(() => document.fonts.ready)
      await p.mouse.move(13, 39)
      await p.waitForTimeout(320)
      await el.screenshot({ path: file, scale: 'css' })
    }
    return { home, app, p, runtime, errors, api, btn, click, tool, ready, shot }
  } catch (e) {
    await app.close()
    throw e
  }
}
module.exports = { launch, root, binary }
