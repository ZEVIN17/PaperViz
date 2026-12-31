'use strict'
// Inspect the user-facing menu and shortcuts without invoking OCR or sending requests.
const { openPractice } = require('../practice.cjs')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { withReader, installed, artifact } = require('./dev.cjs')
const report = {
  recordedAt: new Date().toISOString(),
  build: installed ? 'macOS DMG' : 'development',
  runs: [],
  boundary:
    'Native Electron keyboard and pointer actions on the CC0 sample. This checks the menu entries for OCR and PDF export, without launching OCR, exporting or making model requests.',
}
async function run(lang) {
  const dark = lang === 'zh'
  const t = (zh, en) => (dark ? zh : en)
  const trial = { lang, checks: [], popovers: [], errors: [] }
  report.runs.push(trial)
  const check = (value, msg) => {
    assert(value, msg)
    trial.checks.push(msg)
  }
  await withReader(
    async ({ p, click, app, dmg, api }) => {
      if (report.dmg) assert.equal(report.dmg, dmg)
      report.dmg = dmg
      await app.evaluate(({ BrowserWindow }, dark) => {
        const win = BrowserWindow.getAllWindows()[0]
        win.setContentSize(...(dark ? [1040, 790] : [1220, 817]))
        win.webContents.setZoomFactor(dark ? 1.25 : 1)
      }, dark)
      await p.emulateMedia({ colorScheme: dark ? 'dark' : 'light' })
      p.on('pageerror', (e) => trial.errors.push(e.message))
      const button = (name) => p.getByRole('button', { name, exact: true }).first()
      const pop = p.locator('.pv-pop:popover-open')
      const focus = (el) => el.evaluate((b) => document.activeElement === b)
      const press = (s) => p.keyboard.press(s)
      const inspect = async (name) => {
        await pop.waitFor()
        await pop.evaluate((el) => Promise.allSettled(el.getAnimations().map((a) => a.finished)))
        const box = await pop.evaluate((el) => {
          const rect = el.getBoundingClientRect()
          return {
            left: Math.round(rect.left),
            right: Math.round(innerWidth - rect.right),
            bottom: Math.round(innerHeight - rect.bottom),
            overflow: el.scrollWidth - el.clientWidth,
          }
        })
        trial.popovers.push({ name, ...box })
        assert(
          box.left >= 0 && box.right >= 0 && box.bottom >= 0 && box.overflow <= 1,
          'Popover clipped or overflowing',
        )
      }
      trial.dictionary = []
      for (const [term, head, gloss] of [
        ['analysis', 'analysis', '分析'],
        ['statistic', 'statistic', '统计量'],
        ['LLMs', 'LLM', '大语言模型'],
        ['ablation study', 'ablation study', '消融实验'],
        ['ran', 'run', '运行'],
        ['state-of-the-art', 'state of the art', '先进'],
      ]) {
        const t0 = performance.now()
        const hit = await api('lens.word', { text: term })
        trial.dictionary.push({
          term,
          head: hit?.head,
          ms: +(performance.now() - t0).toFixed(3),
          ipa: !!hit?.phonetic,
        })
        assert.equal(hit?.head, head)
        assert(hit.meanings.join(' ').includes(gloss))
      }
      check(
        (await api('lens.word', { text: 'zzjqpsvz' })) === null,
        'Six successful dictionary queries and an explicit miss through the desktop bridge',
      )
      await openPractice(p)
      await p.locator('.page[data-ready=true][data-page="1"]').waitFor()
      const nav = p.locator('.pageNav input')
      const zoom = button(t('缩放', 'Zoom'))
      const more = button(t('更多阅读工具', 'More reading tools'))
      const find = button(t('查找', 'Search'))
      const capture = button(t('框选图表', 'Capture figure'))
      const previous = button(t('跳转前的位置', 'Previous location'))
      const labels = (selector) =>
        p
          .locator(selector)
          .evaluate((el) =>
            [...el.querySelectorAll('button,input')]
              .filter((x) => x.getClientRects().length)
              .map((x) => x.getAttribute('aria-label') || x.innerText),
          )
      trial.viewport = await p.evaluate(() => ({ width: innerWidth, height: innerHeight }))
      trial.reading = await labels('.pv-read-bar')
      check(
        (await nav.isVisible()) &&
          (await zoom.isVisible()) &&
          (await more.isVisible()) &&
          (await find.isVisible()) &&
          !(await capture.isVisible()) &&
          !(await previous.isVisible()),
        'Page, search, zoom and more visible. Capture and previous location nested',
      )
      await nav.fill('4')
      await nav.press('Escape')
      check((await nav.inputValue()) === '1', 'Escape cancels page editing')
      await nav.fill('3')
      await nav.press('Enter')
      await p.locator('.page[data-ready=true][data-page="3"]').waitFor()
      await more.focus()
      await press('ArrowDown')
      await inspect('reading')
      check(
        (await previous.isEnabled()) &&
          (await capture.isVisible()) &&
          (await button(t('识别本页文字', 'OCR this page')).isVisible()),
        'Reading menu reachable by keyboard with previous, capture and OCR',
      )
      await previous.click()
      await p.waitForFunction(() => document.querySelector('.pageNav input')?.value === '1')
      check(
        (await focus(more)) && !(await pop.isVisible()),
        'Previous location restores the page and menu trigger focus',
      )
      await zoom.focus()
      await press('ArrowDown')
      await inspect('zoom')
      check(await focus(button(t('放大', 'Zoom in'))), 'ArrowDown focuses the first available zoom option')
      await press('End')
      await press('Home')
      await press('Escape')
      await pop.waitFor({ state: 'hidden' })
      check(await focus(zoom), 'Escape restores zoom trigger focus')
      await zoom.click()
      await button('125%').click()
      check((await zoom.innerText()).includes('125%'), 'Zoom preset reflected in the toolbar')
      await press('Meta+0')
      check((await zoom.innerText()).includes('100%'), 'Zoom reset shortcut')
      await find.click()
      await p.locator('.drawer input').waitFor()
      await press('Escape')
      check(!(await p.locator('.drawer').isVisible()), 'Search dismisses independently')
      await p.evaluate(() => {
        window.sampleActionLabels = []
        const observe = () => {
          for (const button of document.querySelectorAll('.pv-tr-bar > button.primary:enabled')) {
            if (button.getClientRects().length) window.sampleActionLabels.push(button.innerText)
          }
        }
        window.sampleWatcher = new MutationObserver(observe)
        window.sampleWatcher.observe(document.querySelector('.workspace'), {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['disabled'],
        })
      })
      await p.locator('[data-tool=translate]').click()
      await p.locator('[data-mode=paper]').click()
      const view = p.locator('button.lens-link')
      if (await view.isVisible()) await view.click()
      await p.locator('.pv-sheet[data-leaf="1"][data-ready=true]').waitFor()
      await button(t('双语 PDF', 'Bilingual PDF')).waitFor()
      const actions = await p.evaluate(() => {
        window.sampleWatcher.disconnect()
        return window.sampleActionLabels
      })
      check(
        actions.length === 0,
        'No active translate-all or resume action while opening the included sample translation',
      )
      trial.translation = await labels('.side header')
      const sync = button(t('同步滚动', 'Sync scrolling'))
      const options = button(t('翻译设置', 'Translation settings'))
      check(
        (await sync.isVisible()) &&
          (await options.isVisible()) &&
          !trial.translation.some((x) => /^(Reflow|Matched|重排|保版)$/.test(x)),
        'Sync, translation options and completed PDF action, no mode switches',
      )
      await sync.click()
      check((await sync.getAttribute('aria-pressed')) === 'false', 'Scroll sync toggles')
      await options.focus()
      await press('Enter')
      await inspect('translation')
      const glossary = p.getByLabel(t('术语表', 'Glossary'), { exact: true })
      check(
        (await glossary.isVisible()) && (await pop.locator('select').isVisible()),
        'Language and glossary in translation settings',
      )
      await glossary.focus()
      await press('Escape')
      await pop.waitFor({ state: 'hidden' })
      check(
        (await focus(options)) && (await sync.isVisible()),
        'Escape in the form returns to translation controls',
      )
      assert.deepEqual(trial.errors, [])
    },
    { lang, fresh: true },
  )
}
async function main() {
  try {
    for (const lang of ['en', 'zh']) await run(lang)
    report.passed = true
  } finally {
    fs.writeFileSync(
      path.join(__dirname, '../../docs/connect', artifact('toolbar.json')),
      JSON.stringify(report, null, 2) + '\n',
    )
    console.log(report.runs.map((r) => [r.lang, r.checks.length, r.errors]))
  }
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
