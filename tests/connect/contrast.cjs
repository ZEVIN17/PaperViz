'use strict'
const { openPractice } = require('../practice.cjs')
const fs = require('node:fs')
const path = require('node:path')
if (!process.argv.includes('--fresh') && !process.argv.includes('--installed'))
  process.argv.push('--installed')
const { withReader, installed } = require('./dev.cjs')
const assert = require('node:assert/strict')
const langList = ['en', 'zh']
const base = require('../../docs/connect/' + (installed ? 'installed-' : '') + 'accessibility.json')
const lum = (rgb) =>
  rgb.reduce(
    (sum, v, i) =>
      sum + [0.2126, 0.7152, 0.0722][i] * (v <= 10.31475 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4),
    0,
  )
const ratio = (fg, bg) => {
  const a = lum(fg),
    b = lum(bg)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}
const hex = (c) => '#' + c.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')
const report = {
  recordedAt: new Date().toISOString(),
  build: installed ? 'macOS DMG' : 'development',
  checks: [],
  keyboard: [],
  layouts: [],
  issues: [],
  boundary:
    'Sampled rendered backdrops for unresolved text contrast. Keyboard and accessibility-tree checks in Electron. No operating-system screen reader or real OS display scaling.',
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
      assert.equal(base.dmg, dmg)
      const script = fs.readFileSync(
        require.resolve('axe-core/axe.min.js', {
          paths: [path.resolve(root, 'site/.env-qa'), path.resolve(root, '../../site/.env-qa')],
        }),
        'utf8',
      )
      async function audit(view) {
        await p.waitForTimeout(210)
        const { rows, skips, width, height } = await p.evaluate(async () => {
          await document.fonts.ready
          const result = await axe.run(document, { runOnly: ['color-contrast'] })
          const nodes = result.incomplete.flatMap((r) => r.nodes.map((n) => n.target[0]))
          const rows = [],
            skips = {}
          const skip = (k) => (skips[k] = (skips[k] || 0) + 1)
          for (const selector of nodes) {
            const el = document.querySelector(selector)
            if (!el) {
              skip('notFound')
              continue
            }
            if (el.closest('.textLayer')) {
              skip('pdfTextLayer')
              continue
            }
            if (el.matches(':disabled')) {
              skip('disabled')
              continue
            }
            if (document.querySelector('dialog[open]') && !el.closest('dialog')) {
              skip('inert')
              continue
            }
            const css = getComputedStyle(el)
            const words = [...el.childNodes].filter(
              (n) => n.nodeType === 3 && /[\p{L}\p{N}]/u.test(n.textContent),
            )
            const ranges = words.flatMap((n) => {
              const r = new Range()
              r.selectNodeContents(n)
              return Array.from(r.getClientRects())
            })
            if (!ranges.length) {
              skip('noDirectLetters')
              continue
            }
            let opacity = 1
            for (let q = el; q; q = q.parentElement) opacity *= Number(getComputedStyle(q).opacity)
            const color = css.color.match(/[\d.]+/g).map(Number)
            const points = []
            for (const r of ranges)
              for (const offset of [0.1, 0.3, 0.5, 0.7, 0.9]) {
                const x = r.x + r.width * offset,
                  y = r.y + r.height * 0.5
                if (document.elementFromPoint(x, y) === el) points.push([x, y])
              }
            if (!points.length) {
              skip('offscreenOrOccluded')
              continue
            }
            rows.push({
              selector,
              fg: color.slice(0, 3),
              opacity: opacity * (color[3] ?? 1),
              points,
              size: parseFloat(css.fontSize),
              weight: Number(css.fontWeight),
            })
          }
          for (const el of document.querySelectorAll(
            'input:placeholder-shown,textarea:placeholder-shown,.editor:empty',
          )) {
            if (el.disabled || !el.getClientRects().length || (!el.placeholder && !el.dataset.placeholder))
              continue
            const pseudo = el.matches('.editor') ? '::before' : '::placeholder'
            const css = getComputedStyle(el, pseudo),
              r = el.getBoundingClientRect()
            const color = css.color.match(/[\d.]+/g).map(Number)
            const points = [0.25, 0.5, 0.75]
              .map((v) => [r.x + r.width * v, r.y + Math.min(17, r.height / 2)])
              .filter(([x, y]) => document.elementFromPoint(x, y) === el)
            if (!points.length) continue
            const selector = el.tagName.toLowerCase() + (el.className ? '.' + el.className : '') + pseudo
            rows.push({
              selector,
              fg: color.slice(0, 3),
              opacity: Number(css.opacity) * (color[3] ?? 1),
              points,
              size: parseFloat(css.fontSize),
              weight: Number(css.fontWeight),
            })
          }
          // Hide only the glyph paint in this test window. The backdrop and layout stay in place.
          const style = document.createElement('style')
          style.id = 'contrast-probe'
          style.textContent =
            '*, *::before, *::placeholder { -webkit-text-fill-color: transparent !important; text-shadow: none !important; caret-color: transparent !important; }'
          document.head.append(style)
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
          return { rows, skips, width: innerWidth, height: innerHeight }
        })
        const colors = rows.length
          ? await app.evaluate(
              async ({ BrowserWindow }, { rows, width, height }) => {
                const img = await BrowserWindow.getAllWindows()[0].webContents.capturePage()
                const scale = img.getScaleFactors().at(-1)
                const pixels = img.toBitmap({ scaleFactor: scale })
                const W = Math.round(img.getSize().width * scale),
                  H = Math.round(img.getSize().height * scale)
                if (W * H * 4 !== pixels.length) throw new Error('Capture dimensions mismatch')
                return rows.map((r) =>
                  r.points.map(([x, y]) => {
                    const i = 4 * (Math.floor((y * H) / height) * W + Math.floor((x * W) / width))
                    return [pixels[i + 2], pixels[i + 1], pixels[i]]
                  }),
                )
              },
              { rows, width, height },
            )
          : []
        await p.evaluate(() => document.querySelector('#contrast-probe')?.remove())
        const samples = rows.map(({ selector, fg, opacity, size, weight, points }, i) => {
          const pairs = colors[i]
            .map((bg) => {
              const ink = fg.map((c, j) => Math.round(opacity * c + (1 - opacity) * bg[j]))
              return { ink: hex(ink), bg: hex(bg), ratio: ratio(ink, bg) }
            })
            .sort((a, b) => a.ratio - b.ratio)
          const worst = pairs[0],
            min = size >= 24 || (weight >= 700 && size >= 18.6667) ? 3 : 4.5
          const row = { selector, ...worst, ratio: +worst.ratio.toFixed(3), min, points: points.length }
          if (worst.ratio < min) report.issues.push({ lang, view, ...row })
          return row
        })
        report.checks.push({ lang, view, skips, samples })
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
        await btn.focus()
        await p.keyboard.press('Enter')
        if (tool === 'translate') await p.locator('[data-mode=paper]').click()
        await p.waitForTimeout(300)
        await audit(tool)
        if (tool === 'chat') {
          await p.getByRole('log', { name: t('研读对话', 'Reading conversation') }).focus()
          assert.match(await p.locator('.chat').ariaSnapshot(), /log/)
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
          assert.match(await crop.ariaSnapshot(), /region/)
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

  const dest = installed ? 'contrast.json' : 'development-contrast.json'
  const output = path.resolve(__dirname, '../../docs/connect', dest)
  if (fs.existsSync(output)) {
    const prev = JSON.parse(fs.readFileSync(output, 'utf8'))
    if (prev.firstFailure) report.firstFailure = prev.firstFailure
    else if (!prev.passed && prev.dmg !== report.dmg)
      report.firstFailure = {
        dmg: prev.dmg,
        recordedAt: prev.recordedAt,
        samples: prev.samples,
        points: prev.points,
        issues: prev.issues,
      }
  }
  report.keyboardChecks = [
    'Enter and Space activation',
    '15 Tab presses remained in the modal',
    'Escape focus return',
    'Keyboard activation of all four tools',
    'Localized chat log and figure preview region exposed to the Chromium accessibility tree',
    'Home and ArrowDown scrolled the figure',
  ]
  report.baselineStates = base.checks.filter((x) => x.needsReview.includes('color-contrast')).length
  report.samples = report.checks.flatMap((t) => t.samples).length
  report.points = report.checks.flatMap((t) => t.samples).reduce((s, x) => s + x.points, 0)
  console.log(report.samples, report.points, report.issues.slice(0, 6))
  fs.writeFileSync(
    path.resolve(__dirname, '../../docs/connect', dest),
    JSON.stringify(report, null, 2) + '\n',
  )
  if (installed) fs.copyFileSync(output, path.join(path.dirname(output), 'installed-contrast.json'))
  if (!report.passed) process.exitCode = 1
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
