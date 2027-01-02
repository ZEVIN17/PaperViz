'use strict'
const { openPractice } = require('../practice.cjs')
const fs = require('node:fs')
const path = require('node:path')
const { withReader, installed, artifact } = require('./dev.cjs')
const assert = require('node:assert/strict')
const preview = process.argv.includes('--preview')
const langList = preview ? ['en'] : ['en', 'zh']
const report = {
  recordedAt: new Date().toISOString(),
  build: installed ? 'macOS DMG' : 'development',
  checks: [],
  keyboard: [],
  layouts: [],
  issues: [],
  boundary:
    'Automated WCAG 2.0/2.1 A and AA checks and keyboard interaction in the Electron renderer. No operating-system screen reader or real OS display scaling.',
}
async function run(lang) {
  const t = (zh, en) => (lang === 'zh' ? zh : en)
  await withReader(
    async ({ p, root, app, click, dmg }) => {
      if (report.dmg) assert.equal(dmg, report.dmg, 'Installer changed between languages')
      report.dmg = dmg
      const dark = lang === 'zh'
      if (dark)
        await app.evaluate(({ BrowserWindow }) => {
          const window = BrowserWindow.getAllWindows()[0]
          window.setContentSize(1060, 770)
          window.webContents.setZoomFactor(1.25)
        })
      async function screen(file) {
        const b64 = await app.evaluate(async ({ BrowserWindow }) => {
          const capture = await BrowserWindow.getAllWindows()[0].webContents.capturePage()
          return capture.toJPEG(87).toString('base64')
        })
        fs.writeFileSync(
          path.resolve(__dirname, '../../docs/connect', artifact(file)),
          Buffer.from(b64, 'base64'),
        )
      }
      const script = fs.readFileSync(
        require.resolve('axe-core/axe.min.js', {
          paths: [path.resolve(root, 'site/.env-qa'), path.resolve(root, '../../site/.env-qa')],
        }),
        'utf8',
      )
      const audit = async (view) => {
        await p.evaluate(async () => {
          await document.fonts.ready
          // Snapshot finished transitions while keeping perpetual loading indicators out of this wait.
          await Promise.allSettled(
            document
              .getAnimations()
              .filter((a) => a.effect?.getComputedTiming().endTime < 500)
              .map((a) => a.finished),
          )
        })
        const stats = await p.evaluate(async () => {
          const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']
          const { violations, incomplete, passes } = await window.axe.run(document, {
            runOnly: { type: 'tag', values: tags },
          })
          return {
            axe: window.axe.version,
            passes: passes.length,
            needsReview: incomplete.map((x) => x.id),
            violations: violations.map((v) => ({
              rule: v.id,
              count: v.nodes.length,
              sample: v.nodes
                .slice(0, 3)
                .map((n) => ({ selector: n.target[0], failure: n.failureSummary })),
            })),
          }
        })
        report.axe = stats.axe
        report.checks.push({ lang, view, passes: stats.passes, needsReview: stats.needsReview })
        if (stats.violations.length) {
          report.issues.push({ lang, view, violations: stats.violations })
          console.log(view, JSON.stringify(stats.violations).slice(0, 890))
        }
      }
      const settings = t('设置', 'Settings')
      const button = (name) => p.getByRole('button', { name, exact: true }).first()
      await button(settings).waitFor()
      await p.emulateMedia({ colorScheme: dark ? 'dark' : 'light' })
      await p.evaluate(script)
      await audit('library')
      await button(settings).focus()
      await p.keyboard.press('Enter')
      const dialog = p.getByRole('dialog', { name: settings })
      await dialog.waitFor()
      if (dark) {
        await dialog.getByLabel(t('界面字号', 'Type size')).selectOption('17')
        await p.waitForFunction(() => document.documentElement.style.fontSize === '17px')
      }
      const dims = await p.evaluate(() => ({
        width: innerWidth,
        height: innerHeight,
        dark: matchMedia('(prefers-color-scheme: dark)').matches,
        font: getComputedStyle(document.documentElement).fontSize,
      }))
      const zoom = await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].webContents.getZoomFactor(),
      )
      report.layouts.push({ lang, zoom, ...dims })
      for (let n = 0; n < 15; n++) {
        await p.keyboard.press('Tab')
        assert(await p.evaluate(() => document.activeElement?.closest('dialog') != null), 'Tab left modal')
      }
      for (const name of [
        t('通用', 'General'),
        t('模型服务', 'AI providers'),
        'Obsidian',
        'Zotero',
        'CLI · MCP',
        t('帮助与反馈', 'Help & feedback'),
      ]) {
        const nav = dialog.getByRole('button', { name, exact: true }).first()
        await nav.focus()
        await p.keyboard.press('Space')
        await dialog.getByRole('heading', { name, exact: true }).waitFor()
        await audit(name)
        if (name === 'CLI · MCP') {
          await click(t('启用本机接口', 'Enable local tools'))
          await click(t('查看配置', 'Show setup'))
          const toml = dialog.getByLabel('Codex · TOML')
          await toml.focus()
          assert(await toml.evaluate((e) => e.selectionStart === 0 && e.selectionEnd === e.value.length))
          await audit('mcp-setup')
          await click(t('断开', 'Disconnect'))
        }
        if (name === t('模型服务', 'AI providers')) {
          const field = dialog.getByLabel(t('模型名称', 'Model ID'), { exact: true })
          const local = dialog.getByRole('button', { name: t('本地模型', 'Local model'), exact: true })
          await local.click()
          await field.fill('pending-local-model')
          await audit('local-model')
          await dialog.getByRole('button', { name: t('自备 API', 'API key'), exact: true }).click()
          await field.fill('other-provider')
          await dialog.getByRole('button', { name: t('应用选择', 'Apply'), exact: true }).click()
          await dialog
            .getByRole('status')
            .filter({ hasText: t('设置已保存', 'Preferences saved') })
            .waitFor()
          await audit('api-model')
          await local.click()
          assert.equal(await field.inputValue(), 'pending-local-model')
        }
        if (name === t('帮助与反馈', 'Help & feedback')) {
          const file = dialog.locator('input[type=file]')
          await file.setInputFiles({
            name: 'screen.png',
            mimeType: 'image/png',
            buffer: await nav.screenshot(),
          })
          await dialog.locator('img').waitFor()
          await audit('feedback-image')
          await click(t('移除截图', 'Remove screenshot'))
          assert.equal(await file.inputValue(), '')
          assert.equal(await dialog.locator('img').count(), 0)
        }
      }
      await p.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
      report.keyboard.push({
        lang,
        returnedToSettings: await button(settings).evaluate((b) => b === document.activeElement),
      })
      await openPractice(p)
      await p.locator('.page[data-ready=true][data-page="1"]').waitFor()
      await audit('reader')
      for (const tool of ['note', 'chat', 'translate', 'vision']) {
        const btn = p.locator('[data-tool="' + tool + '"]').first()
        assert.equal(await btn.count(), 1)
        await btn.click()
        if (tool === 'translate') await p.locator('[data-mode=paper]').click()
        await p.waitForTimeout(300)
        await audit(tool)
        if (tool === 'chat') {
          await p.getByRole('log', { name: t('研读对话', 'Reading conversation') }).focus()
          if (dark) await screen('zoom-chat.jpg')
        }
        if (tool === 'vision') {
          const crop = p.locator('.crop')
          await crop.waitFor()
          const fullPage = p.getByRole('button', { name: t('查看完整页', 'Show full page'), exact: true })
          if (await fullPage.isVisible()) await fullPage.click()
          const zoom = p
            .locator('.v-header')
            .getByRole('button', { name: t('放大', 'Zoom in'), exact: true })
          if (await zoom.isVisible()) await zoom.click()
          await p.waitForFunction(
            () =>
              document.querySelector('.crop')?.scrollHeight > document.querySelector('.crop')?.clientHeight,
          )
          await crop.focus()
          if (dark) await screen('zoom-figure.jpg')
          await p.keyboard.press('Home')
          await p.waitForTimeout(220)
          const y = await crop.evaluate((x) => x.scrollTop)
          await p.keyboard.press('ArrowDown')
          await p.waitForTimeout(250)
          assert(
            (await crop.evaluate((x) => x.scrollTop)) > y,
            'Figure preview did not scroll on ArrowDown.',
          )
          await click(t('查看大图', 'Enlarge'))
          await p.getByRole('dialog').waitFor()
          await audit('figure-expanded')
          await p.keyboard.press('Escape')
        }
      }
    },
    { lang, fresh: true },
  )
}
;(async () => {
  for (const lang of langList) await run(lang)
  console.log(report.checks.length, report.keyboard, report.issues.length)
  report.passed = report.issues.length === 0 && report.keyboard.every((t) => t.returnedToSettings)
  if (preview) return
  const dest = artifact('accessibility.json')
  fs.writeFileSync(
    path.resolve(__dirname, '../../docs/connect', dest),
    JSON.stringify(report, null, 2) + '\n',
  )
  assert(report.passed, 'Review recorded violations and keyboard results')
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
