'use strict'
// Exercise the copy action offline. Do not touch the OS clipboard or install.
const { chromium } = require('playwright')
const path = require('node:path')
const fs = require('node:fs')
const { pathToFileURL } = require('node:url')
const assert = require('node:assert/strict')
;(async () => {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    for (const lang of ['zh', 'en']) {
      const page = await browser.newPage({
        offline: true,
        viewport: { width: lang === 'zh' ? 1180 : 390, height: 820 },
        reducedMotion: 'reduce',
      })
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('request', (request) => {
        if (/^https?:/.test(request.url())) errors.push('unexpected network')
      })
      await page.addInitScript(() => {
        window.prompts = []
        Object.defineProperty(navigator, 'clipboard', {
          value: {
            writeText: async (s) => {
              if (window.prompts.length) throw Error('denied')
              window.prompts.push(s)
            },
          },
        })
      })
      for (const dir of ['site/.env-qa/source', 'site/dist']) {
        const file = path.resolve(dir, lang === 'zh' ? 'index.html' : 'en.html')
        await page.goto(pathToFileURL(file).href + '#download')
        await page.evaluate(() => document.fonts.ready)
        const button = page.locator('#copy-install')
        if (dir.endsWith('source')) {
          assert.equal(await button.count(), 0)
          continue
        }
        await button.waitFor()
        assert.equal(await page.evaluate(() => window.prompts.length), 0)
        if (process.env.PV_SHOTS) {
          fs.mkdirSync(process.env.PV_SHOTS, { recursive: true })
          await page
            .locator('#download')
            .screenshot({ path: path.join(process.env.PV_SHOTS, lang + '-ai-install.png') })
        }
        await button.press('Enter')
        const prompts = await page.evaluate(() => window.prompts)
        assert.equal(prompts.length, 1)
        assert(prompts[0].endsWith('https://github.com/ZEVIN17/PaperViz/blob/main/INSTALL.md'))
        assert(prompts[0].includes(lang === 'zh' ? '完成默认配置' : 'default settings'))
        assert.match(
          prompts[0],
          lang === 'zh'
            ? /首次安装.*允许.*已登录的本机客户端.*问答和翻译.*核验/
            : /first install.*signed-in local client.*chat and translation.*verify/,
        )
        for (const doc of ['INSTALL.md', lang === 'zh' ? 'README.zh-CN.md' : 'README.md']) {
          assert(fs.readFileSync(doc, 'utf8').split(/\r?\n/).includes(prompts[0]), doc + ' prompt differs')
        }
        assert.equal(await page.locator('#install-command').isVisible(), false)
        await button.click()
        const alt = page.locator('#install-command')
        await alt.waitFor()
        assert.equal(await alt.inputValue(), prompts[0])
        assert(
          await alt.evaluate(
            (el) =>
              document.activeElement === el && el.selectionEnd === el.value.length && !el.selectionStart,
          ),
        )
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        assert.deepEqual(errors, [])
        console.log(lang, 'source hidden, explicit copy, keyboard, clipboard denial, no network passed')
      }
      await page.close()
    }
  } finally {
    await browser.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
