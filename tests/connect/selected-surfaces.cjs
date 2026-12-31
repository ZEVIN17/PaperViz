'use strict'
// macOS DMG, real Electron window, disposable profile. No OS appearance or accessibility changes.
const { openPractice } = require('../practice.cjs')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const assert = require('node:assert/strict')
const { withReader, installed } = require('./dev.cjs')
const before = process.argv.includes('--before')
if (!installed && !process.argv.includes('--fresh')) throw new Error('Use --installed or --fresh')
if (before && !installed) throw new Error('--before requires --installed')
process.argv.push('--keep-setup')
const out = path.resolve(
  __dirname,
  '../../evidence/phase2',
  installed ? (before ? 'controls-before' : 'controls') : 'controls-development',
)
const hash = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')
const report = {
  started: new Date().toISOString(),
  version: require('../../package.json').version,
  build: installed ? 'macOS DMG' : 'isolated development build',
  platform: process.platform,
  arch: process.arch,
  method:
    'New PaperViz profile per run. CC0 sample. Explicit theme choice. Normal rendering plus Chromium forced-colors media emulation in the app only. Keyboard uses Tab, Shift+Tab and arrows. No CSS overrides or image edits. PNG clips use device scale.',
  exclusions: ['Native Windows high contrast', 'OS accessibility settings', 'Screen reader testing'],
  runs: [],
  issues: [],
  passed: false,
}
const labels = {
  theme: ['主题选项', 'Theme options'],
  toolbar: ['缩放菜单', 'Zoom menu'],
  dock: ['右侧工具条', 'Tool rail'],
  words: ['词句', 'Words'],
  paper: ['全文', 'Paper'],
  sync: ['同步滚动', 'Sync scrolling'],
}
const settle = async (p) => {
  await p.evaluate(async () => {
    await document.fonts.ready
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    const short = document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime <= 600)
    await Promise.allSettled(short.map((a) => a.finished))
  })
  await p.waitForTimeout(95)
}
const inspect = async (el) =>
  el.evaluate((button) => {
    const root = document.documentElement
    const css = (node, pseudo = null) => {
      const s = getComputedStyle(node, pseudo)
      if (pseudo && ['none', 'normal'].includes(s.content)) return null
      const lengths = [...s.boxShadow.matchAll(/(-?[0-9.]+)px/g)].map((m) => Number(m[1]))
      const flat = lengths.some(
        (x, i) =>
          i % 4 === 0 && x === 0 && lengths[i + 1] === 0 && lengths[i + 2] === 0 && lengths[i + 3] > 0,
      )
      const lifted = lengths.some((x, i) => i % 4 === 2 && x > 0)
      const border = ['Top', 'Right', 'Bottom', 'Left'].some(
        (k) =>
          parseFloat(s['border' + k + 'Width']) > 0 &&
          !['none', 'hidden'].includes(s['border' + k + 'Style']) &&
          !['transparent', 'rgba(0, 0, 0, 0)'].includes(s['border' + k + 'Color']),
      )
      return {
        background: s.backgroundColor,
        foreground: s.color,
        weight: s.fontWeight,
        shadow: s.boxShadow,
        outline: s.outline,
        width: s.outlineStyle === 'none' || s.outlineStyle === 'hidden' ? 0 : parseFloat(s.outlineWidth),
        offset: s.outlineOffset,
        border: s.borderTop,
        visibleBorder: border,
        lifted,
        flat,
        transform: s.transform,
      }
    }
    const group = button.closest('.lens-switch')
    const toolbar = button.closest('.pv-tr-bar')
    const clip = toolbar?.getBoundingClientRect()
    const rect = button.getBoundingClientRect()
    const paint = css(button)
    const outside = Math.max(0, paint.width + parseFloat(paint.offset))
    return {
      focusClearance: clip
        ? Math.min(
            rect.left - clip.left,
            clip.right - rect.right,
            rect.top - clip.top,
            clip.bottom - rect.bottom,
          ) - outside
        : null,
      theme: root.dataset.theme,
      input: root.dataset.input,
      forced: matchMedia('(forced-colors: active)').matches,
      focused: document.activeElement === button,
      focusVisible: button.matches(':focus-visible'),
      active: button.classList.contains('active'),
      pressed: button.getAttribute('aria-pressed'),
      expanded: button.getAttribute('aria-expanded'),
      name: button.getAttribute('aria-label') || button.textContent.trim(),
      styles: css(button),
      before: css(button, '::before'),
      after: css(button, '::after'),
      indicator: group && css(group, '::before'),
      shown: group?.dataset.show,
      peers: group
        ? [...group.querySelectorAll('button')].map((b) => ({
            mode: b.dataset.mode,
            active: b.classList.contains('active'),
            pressed: b.getAttribute('aria-pressed'),
          }))
        : undefined,
    }
  })
async function run(lang, theme) {
  const t = (zh, en) => (lang === 'zh' ? zh : en)
  const key = lang + '-' + theme
  const result = { lang, theme, key, checks: [], errors: [], requests: [] }
  report.runs.push(result)
  await withReader(
    async ({ app, p, dmg, temp }) => {
      if (installed) {
        const archive = path.join(temp, 'Applications/PaperViz.app/Contents/Resources/app.asar')
        const asar = hash(fs.readFileSync(archive))
        if (before) assert.equal(asar, 'a4ccb1c76673ebfa56ecfe9efea4e68d750d11086ccb3daec9063ddcc56a9c0d')
        if (report.asar) {
          assert.equal(asar, report.asar)
          assert.equal(dmg, report.dmg)
        }
        report.asar = asar
        report.dmg = dmg
      } else {
        const source = hash(fs.readFileSync(path.join(temp, 'project/src/controls.css')))
        if (report.source) assert.equal(source, report.source)
        report.source = source
      }
      const button = (name) => p.getByRole('button', { name, exact: true }).first()
      const mode = (id) => p.locator('[data-mode="' + id + '"]')
      const words = mode('words'),
        paper = mode('paper')
      const allModes = p.locator('.pv-tr-bar')
      p.on('pageerror', (e) => result.errors.push(e.name))
      p.on('request', (r) => {
        if (/^https?:/i.test(r.url())) result.requests.push(new URL(r.url()).origin)
      })
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 850))
      const media = (forced) =>
        p.emulateMedia({ colorScheme: theme, forcedColors: forced ? 'active' : 'none' })
      await media(false)
      await p.locator('[data-skip-setup]').waitFor()
      result.window = await p.evaluate(() => ({
        width: innerWidth,
        height: innerHeight,
        scale: devicePixelRatio,
      }))
      const record = async (surface, el, area, action, forced = false) => {
        const keyboard = action !== 'click'
        await settle(p)
        const data = await inspect(el)
        const observations = []
        const check = (ok, msg) => {
          if (!ok) observations.push(msg)
        }
        const ordinaryPointer = !keyboard && !forced
        const lens = surface === 'words' || surface === 'paper'
        const selected =
          surface === 'toolbar' ? data.expanded === 'true' : data.pressed === 'true' && data.active
        check(data.theme === theme, 'theme')
        check(data.forced === forced, 'media')
        check(data.input === (keyboard ? 'keyboard' : 'pointer'), 'input')
        check(selected, 'selection')
        if (lens) {
          check(data.shown === surface, 'panel-mode')
          check(
            data.peers.length === 2 &&
              data.peers.every((x) => x.active === (x.mode === surface) && x.pressed === String(x.active)),
            'exclusive-selection',
          )
        }
        if (ordinaryPointer) {
          const decoration = [data.styles, data.before, data.after, data.indicator].filter(Boolean)
          check(
            decoration.every((x) => !x.visibleBorder && x.width === 0 && !x.flat),
            'pointer-ring',
          )
          check((lens ? data.indicator : data.styles)?.lifted, 'missing-shadow')
        }
        if (keyboard) {
          check(data.focused && data.focusVisible, 'keyboard-focus')
          check(data.styles.width >= 2, 'keyboard-outline')
          if (lens) check(data.focusClearance >= 0, 'clipped-keyboard-outline')
        }
        if (forced && !keyboard) check(data.styles.width >= 2, 'forced-selection-outline')
        if (surface === 'sync' && forced) {
          const peer = await inspect(paper)
          data.selectedWithoutFocus = {
            pressed: peer.pressed,
            focused: peer.focused,
            outline: peer.styles.outline,
          }
          check(
            peer.pressed === 'true' && !peer.focused && peer.styles.width >= 2,
            'unfocused-selected-mode',
          )
        }
        const box =
          surface === 'dock'
            ? await area.locator('button').evaluateAll((buttons) => {
                const rects = buttons.map((b) => b.getBoundingClientRect())
                const x = Math.min(...rects.map((r) => r.left)),
                  y = Math.min(...rects.map((r) => r.top))
                return {
                  x,
                  y,
                  width: Math.max(...rects.map((r) => r.right)) - x,
                  height: Math.max(...rects.map((r) => r.bottom)) - y,
                }
              })
            : await area.boundingBox()
        assert(box && box.width > 0 && box.height > 0)
        if (surface === 'toolbar') {
          const panel = await p.locator('.pv-pop:popover-open').first().boundingBox()
          if (panel) {
            const x = Math.min(panel.x, box.x),
              y = Math.min(panel.y, box.y)
            box.width = Math.max(panel.x + panel.width, box.x + box.width) - x
            box.height = Math.max(panel.y + panel.height, box.y + box.height) - y
            box.x = x
            box.y = y
          }
        }
        if (lens || surface === 'sync') {
          // Keep full controls and their shadows, without cutting through an adjacent panel icon.
          const segments = await p
            .locator('.pv-tr-bar .lens-switch,.pv-tr-bar>.lens-sync,.pv-tr-bar>.pv-menu')
            .evaluateAll((elements) => elements.map((el) => el.getBoundingClientRect().right))
          box.width = Math.max(...segments) - box.x
        }
        const padding = lens || surface === 'sync' ? 14 : 24
        const x = Math.max(0, Math.floor(box.x - padding)),
          y = Math.max(0, Math.floor(box.y - padding))
        const clip = {
          x,
          y,
          width: Math.min(result.window.width, Math.ceil(box.x + box.width + padding)) - x,
          height: Math.min(result.window.height, Math.ceil(box.y + box.height + padding)) - y,
        }
        const id = [surface, forced ? 'forced' : 'regular', keyboard ? 'keyboard' : 'pointer'].join('-')
        const file = key + '-' + id + '.png'
        const bytes = await p.screenshot({
          path: path.join(out, file),
          clip,
          scale: 'device',
          timeout: 6000,
        })
        result.checks.push({
          id,
          surface,
          action,
          forced,
          keyboard,
          data,
          clip,
          file,
          sha256: hash(bytes),
          observations,
        })
        for (const reason of observations) report.issues.push({ key, id, reason })
      }
      const click = async (surface, target, area, forced = false) => {
        await target.click()
        await p.mouse.move(16, 82)
        await record(surface, target, area, 'click', forced)
      }
      const tabBack = async (surface, target, area, forced = false) => {
        // The previous interaction was a pointer click. Traverse away and back without programmatic focus.
        await p.keyboard.press('Tab')
        await p.keyboard.press('Shift+Tab')
        await record(surface, target, area, 'Tab → Shift+Tab', forced)
      }
      const skin = p.locator('.skin.' + theme),
        skins = p.locator('.skin-choices')
      await button(t('开始设置', 'Get started')).click()
      await click('theme', skin, skins)
      await tabBack('theme', skin, skins)
      await media(true)
      await click('theme', skin, skins, true)
      await tabBack('theme', skin, skins, true)
      await media(false)
      await openPractice(p)
      await p.locator('.page[data-ready=true][data-page="1"]').waitFor()
      await settle(p)
      const zoom = p.locator('.pv-menu:has(.zoom-value) > button').first()
      await click('toolbar', zoom, p.locator('.pv-read-bar > .row:has(.zoom-value)'))
      await p.keyboard.press('Escape')
      await p.locator('.pv-pop:popover-open').waitFor({ state: 'hidden' })
      const trans = p.locator('[data-tool="translate"]')
      await click('dock', trans, p.locator('.dock'))
      await paper.click()
      await click('words', words, allModes)
      await click('paper', paper, allModes)
      const arrow = async (direction, target, forced = false) => {
        await p.keyboard.press(direction)
        await record(direction === 'ArrowLeft' ? 'words' : 'paper', target, allModes, direction, forced)
      }
      await arrow('ArrowLeft', words)
      await arrow('ArrowRight', paper)
      const sync = p.locator('.pv-tr-bar > .lens-sync')
      await sync.click()
      await click('sync', sync, allModes)
      await media(true)
      await click('words', words, allModes, true)
      await click('paper', paper, allModes, true)
      await arrow('ArrowLeft', words, true)
      await arrow('ArrowRight', paper, true)
      await sync.click()
      await click('sync', sync, allModes, true)
      await trans.click()
      await click('dock', trans, p.locator('.dock'), true)
      await click('toolbar', zoom, p.locator('.pv-read-bar > .row:has(.zoom-value)'), true)
      await p.keyboard.press('Escape')
      if (result.errors.length || result.requests.length) report.issues.push({ key, reason: 'runtime' })
      result.complete = true
    },
    { lang },
  )
}
const escape = (x) => String(x).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
function preview() {
  const groups = [...new Set(report.runs.flatMap((r) => r.checks.map((c) => c.id)))]
  const languages = { zh: '中文', en: 'English' },
    themes = { light: '浅色 · Light', dark: '深色 · Dark' }
  const count = report.runs.reduce((n, r) => n + r.checks.length, 0)
  let html =
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; img-src 'self'\">" +
    '<title>PaperViz · 控件复核 / Control review</title><style>' +
    '*{box-sizing:border-box}body{margin:auto;max-width:1380px;padding:5vw 4vw;color:#302e2a;background:#f8f7f4;font:15px/1.55 system-ui,sans-serif}' +
    'h1,h2{font:500 clamp(1.65rem,4.5vw,3.6rem)/1.2 Georgia,serif;margin:.45em 0}h2{font:600 1.35rem/1.3 system-ui,sans-serif}' +
    'p{max-width:78ch;margin:.35em 0}small,figcaption{color:#615a54}section{border-top:1px solid #cfc7bd;margin-top:2.2rem;padding-top:1.1rem}' +
    'a{color:#7c3c24;text-underline-offset:3px}header a{display:inline-block;margin:7px 15px 0 0}' +
    'article{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:1rem}figure{margin:0;min-width:0}' +
    'figure>a{display:flex;align-items:center;justify-content:center;background:#e9e5df;padding:18px 12px;min-height:120px}' +
    'img{display:block;max-width:100%;height:auto}figcaption{line-height:1.5;padding:.5rem 0;font-size:13px}' +
    'strong{font-weight:600;color:#3b352e}code{background:#efe9df;padding:.12em .35em}b{color:#9b3308}' +
    '@media(max-width:670px){article{grid-template-columns:1fr}figure>a{padding:10px 6px}}@media print{section{break-inside:avoid}}' +
    '</style><body><header><small>PAPERVIZ · ' +
    report.version +
    ' · macOS ARM64 · ' +
    (installed ? 'DMG ' + report.dmg?.slice(0, 12) : 'DEV ' + report.source?.slice(0, 12)) +
    '</small>' +
    '<h1>选中与焦点 <span lang="en">Selection &amp; focus</span></h1>' +
    '<p>点击图片查看原尺寸。上排中文，下排英文。左侧浅色，右侧深色。窄屏按相同顺序排列。</p>' +
    '<p lang="en">Open any crop at full size. Chinese precedes English, light precedes dark. The images are unedited Electron window captures.</p>' +
    '<p>强制色由 Chromium 在应用内模拟，未验证 Windows 原生高对比度或系统读屏。</p>' +
    '<p lang="en">Forced colors are emulated in Chromium. Windows High Contrast and screen reader behavior were not tested.</p>' +
    '<p>' +
    count +
    ' 张实拍 · captures　' +
    report.issues.length +
    ' 项待核对 · findings　<a href="report.json">原始记录 / JSON</a></p>' +
    Object.entries(labels)
      .map(([k, v]) => '<a href="#' + k + '">' + v[0] + ' / ' + v[1] + '</a>')
      .join('') +
    '</header><main>'
  for (const [surface, names] of Object.entries(labels)) {
    for (const [n, id] of groups.filter((g) => g.startsWith(surface + '-')).entries()) {
      const forced = id.includes('-forced-'),
        keyboard = id.endsWith('keyboard')
      html +=
        '<section id="' +
        (n ? id : surface) +
        '"><h2>' +
        names.join(' / ') +
        '</h2><p>' +
        (forced ? '模拟强制色 · Emulated forced colors' : '常规 · Regular') +
        '　' +
        (keyboard ? '键盘 · Keyboard' : '鼠标 · Pointer') +
        '</p><article>'
      for (const r of report.runs) {
        const c = r.checks.find((x) => x.id === id)
        if (!c) continue
        const tag = languages[r.lang] + ' · ' + themes[r.theme]
        const style = c.data.styles
        const cue =
          style.width + 'px outline' + ((c.data.indicator || style).lifted ? ' · soft shadow' : '')
        html +=
          '<figure><a href="' +
          c.file +
          '"><img loading="lazy" width="' +
          c.clip.width +
          '" height="' +
          c.clip.height +
          '" alt="' +
          escape([names.join(' / '), tag, c.data.name, c.action].join(' · ')) +
          '" src="' +
          c.file +
          '"></a><figcaption><strong>' +
          tag +
          '</strong>　' +
          escape(c.action) +
          ' · ' +
          cue +
          (c.observations.length ? '　<b>' + escape(c.observations.join(' · ')) + '</b>' : '') +
          '</figcaption></figure>'
      }
      html += '</article></section>'
    }
  }
  fs.writeFileSync(path.join(out, 'index.html'), html + '</main></body></html>\n')
}
;(async () => {
  fs.mkdirSync(out, { recursive: true })
  for (const lang of ['zh', 'en'])
    for (const theme of ['light', 'dark']) {
      await run(lang, theme)
      console.log(lang, theme, report.runs.at(-1).checks.length, 'observations')
    }
  report.passed = report.issues.length === 0 && report.runs.every((r) => r.complete)
  console.log({ dmg: report.dmg, asar: report.asar, source: report.source, issues: report.issues.length })
  if (!report.passed) process.exitCode = 1
})()
  .catch((error) => {
    report.issues.push({ reason: 'incomplete', type: error.name })
    console.error(error)
    process.exitCode = 1
  })
  .finally(() => {
    report.finished = new Date().toISOString()
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n')
    preview()
  })
