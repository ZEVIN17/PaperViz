'use strict'
// Use a temporary PV_HOME, a real filesystem, no model and no running editor.
// The only substituted input is the native directory picker.
const { seedPractice } = require('../practice.cjs')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { setTimeout: sleep } = require('node:timers/promises')
const { withReader, installed } = require('./dev.cjs')
if (!process.argv.includes('--keep-setup')) process.argv.push('--keep-setup')
const before = process.argv.includes('--before')
const out = path.resolve(__dirname, '../../evidence/nightly/knowledge')
fs.mkdirSync(out, { recursive: true })
const report = { time: new Date().toISOString(), installed, before, runs: [] }
async function until(test) {
  for (let i = 0; i < 100; i++) {
    if (await test()) return
    await sleep(100)
  }
  throw Error('Timed out')
}
async function run(lang) {
  const zh = lang === 'zh',
    t = (a, b) => (zh ? a : b)
  const result = { lang, shots: [], errors: [] }
  report.runs.push(result)
  await withReader(
    async ({ p, app, api, click, temp, dmg }) => {
      if (dmg) report.dmg = dmg
      p.on('pageerror', (e) => result.errors.push(e.message))
      await p.context().setOffline(true)
      const fixture = fs.realpathSync(temp)
      const vault = path.join(fixture, 'Reading Room')
      fs.mkdirSync(vault)
      const home = await app.evaluate(({ app }) => app.getPath('userData'))
      assert(home.startsWith(temp) || fs.realpathSync(home).startsWith(fixture + path.sep))
      const registry = path.join(home, 'appData', 'obsidian')
      fs.mkdirSync(registry, { recursive: true })
      fs.writeFileSync(
        path.join(registry, 'obsidian.json'),
        JSON.stringify({ vaults: { example: { path: vault, ts: 1 } } }),
      )
      await app.evaluate(
        ({ dialog, BrowserWindow }, { vault, zh }) => {
          const win = BrowserWindow.getAllWindows()[0]
          win.setContentSize(zh ? 1170 : 860, zh ? 820 : 640)
          win.webContents.setBackgroundThrottling(false)
          dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [vault] })
        },
        { vault, zh },
      )
      await p.emulateMedia({ colorScheme: zh ? 'light' : 'dark' })
      const shot = async (name, selector) => {
        await p.waitForTimeout(300)
        const el = p.locator(selector).last()
        const overflow = await el.evaluate((el) =>
          [
            el,
            ...el.querySelectorAll(
              '.pa-card,.pv-vault,.pv-mirror-report,.pv-mirror-review,.pv-mirror-permission',
            ),
          ]
            .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 2)
            .map((e) => e.className),
        )
        assert.deepEqual(overflow, [])
        const file = (before ? 'before-' : installed ? 'installed-' : 'after-') + lang + '-' + name + '.png'
        await el.screenshot({ path: path.join(out, file), scale: 'css', animations: 'disabled' })
        result.shots.push(file)
      }
      await click(t('开始设置', 'Get started'))
      await click(t('继续', 'Continue'))
      await p.locator('.pa-grid').waitFor()
      await click(t('暂时跳过', 'Skip for now'))
      await click(t('选择库', 'Choose vault'))
      await p.getByRole('button', { name: t('断开', 'Disconnect'), exact: true }).waitFor()
      assert.deepEqual(fs.readdirSync(vault), [])
      await shot('setup', '.pa-stage')
      if (before) return
      assert.equal((await api('connect.libraries')).vaults[0], vault)
      await click(t('允许并开启自动同步', 'Allow automatic sync'))
      await p.locator('.ll-setup .ll-title').filter({hasText:t('已同步','Synced')}).waitFor()
      assert((await api('connect.status')).mirror)
      await click(t('继续', 'Continue'))
      await click(t('进入书桌', 'Open my desk'))
      await require('../first-welcome.cjs')(p)
      await p.locator('.pv-welcome').waitFor({ state: 'hidden' })
      const { id: paper } = await seedPractice(api)
      const save = (html, expected, stamp) =>
        api('save', {
          kind: 'note',
          id: 'demo',
          paper,
          value: { id: 'demo', title: 'Table 1', stamp, html },
          edit: { expected, recovery: 'recovered' },
        })
      await save('<p>Independent check, 6 seconds.</p>', null, 'a')
      const status = () => api('connect.mirrorPaper', { paper })
      await until(async () => (await status()).state === 'synced')
      const file = path.join(vault, (await status()).note)
      assert(fs.readFileSync(file, 'utf8').includes('6 seconds.'))
      fs.appendFileSync(file, 'External evidence.\n')
      const originalWrite = (await status()).updatedAt
      await save('<p>Updated locally.</p>', 'a', 'b')
      await until(async () => {
        const current = await status()
        return current.state === 'synced' && current.updatedAt > originalWrite
      })
      assert.match(fs.readFileSync(file, 'utf8'), /Updated locally/)
      const edited = fs.readFileSync(file, 'utf8').replace('Updated locally.', 'External correction.')
      fs.writeFileSync(file, edited)
      await until(async () => (await status()).state === 'conflict')
      await click(t('设置', 'Settings'))
      await p.locator('.settings nav').getByRole('button', { name: 'Obsidian', exact: true }).click()
      await p.locator('.pv-mirror-row').waitFor()
      await shot('conflict', '.settings')
      await p.locator('.pv-mirror-row').first().click()
      await p.locator('.pv-mirror-review').waitFor()
      await shot('review', '.pv-mirror-review')
      await click(t('保留双方并继续', 'Keep both and resume'))
      await p.locator('.pv-mirror-review').waitFor({ state: 'hidden' })
      const merged = fs.readFileSync(file, 'utf8')
      for (const piece of ['Updated locally.', 'External correction.', 'External evidence.'])
        assert(merged.includes(piece))
      await click(t('断开', 'Disconnect'))
      await until(async () => !(await api('connect.status')).mirror)
      await save('<p>Never export after revocation.</p>', 'b', 'c')
      await sleep(1300)
      assert.equal(fs.readFileSync(file, 'utf8'), merged)
      Object.assign(result, {
        editNotification: true,
        externalDetection: true,
        keepBoth: true,
        revocation: true,
        noWritesBeforeGrant: true,
      })
      assert.deepEqual(result.errors, [])
    },
    { lang },
  )
}
;(async () => {
  for (const lang of ['zh', 'en']) await run(lang)
  fs.writeFileSync(
    path.join(out, (before ? 'before-' : installed ? 'installed-' : '') + 'ui.json'),
    JSON.stringify(report, null, 2) + '\n',
  )
  console.log(report)
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
