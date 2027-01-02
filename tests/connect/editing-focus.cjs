'use strict'
// Real keydown events matter here. fill() alone did not reproduce the first-keystroke outline.
const { openPractice, practiceBook } = require('../practice.cjs')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { withReader, installed } = require('./dev.cjs')
const before = process.argv.includes('--before')
const out = path.resolve(
  __dirname,
  '../../tmp/editing-focus',
  before ? 'before' : installed ? 'installed' : 'dev',
)
fs.mkdirSync(out, { recursive: true })
const report = { version: require('../../package.json').version, installed, runs: [] }
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'

async function run(lang) {
  const zh = lang === 'zh'
  const t = (a, b) => (zh ? a : b)
  const theme = zh ? 'light' : 'dark'
  const log = { lang, theme, checks: [], issues: [], errors: [] }
  report.runs.push(log)
  await withReader(
    async ({ p, app, click, dmg }) => {
      if (installed) {
        await require('../app-identity.cjs')(app, report)
        report.dmg ??= dmg
        assert.equal(report.dmg, dmg)
      }
      p.on('pageerror', (e) => log.errors.push(e.name))
      await p.context().setOffline(true)
      await app.evaluate(({ BrowserWindow }) => {
        const w = BrowserWindow.getAllWindows()[0]
        w.webContents.setBackgroundThrottling(false)
        w.setContentSize(1370, 850)
      })
      await p.emulateMedia({ colorScheme: theme })
      const press = (key) => p.keyboard.press(key)
      const field = (s) => p.locator(s).first()
      const tool = (name) => field('[data-tool="' + name + '"]').click()
      const shot = async (name, selector = '.sheet') => {
        await field(selector).screenshot({
          path: path.join(out, lang + '-' + name + '.png'),
          scale: 'css',
          animations: 'disabled',
        })
      }
      async function check(name, el, step, mode = 'pointer') {
        const state = await el.evaluate((el) => {
          function style(node) {
            const s = getComputedStyle(node)
            const border = ['Top', 'Right', 'Bottom', 'Left'].some((side) => {
              const key = 'border' + side
              return parseFloat(s[key + 'Width']) && s[key + 'Color'] !== 'rgba(0, 0, 0, 0)'
            })
            return {
              width: ['none', 'hidden'].includes(s.outlineStyle) ? 0 : parseFloat(s.outlineWidth),
              border,
              flat: /0px 0px 0px [1-9][\d.]*px/.test(s.boxShadow),
              shadow: s.boxShadow !== 'none',
            }
          }
          const parent = el.closest('.sheet, .composer, .search, .lens-field')
          return {
            active: document.activeElement === el,
            mode: document.documentElement.dataset.input,
            focus: style(el),
            surface: parent && style(parent),
            paper: !!el.closest('.sheet'),
          }
        })
        const id = name + '/' + step
        assert(state.active, id + ' lost focus')
        log.checks.push({ name, step, ...state })
        const layers = [state.focus, state.surface].filter(Boolean)
        if (
          state.mode !== mode ||
          layers.some((x) => x.width || x.flat || x.border) ||
          (state.paper && layers.some((x) => x.shadow)) ||
          (state.surface && state.focus.shadow)
        )
          log.issues.push(id)
      }
      async function edit(name, el, key = 'a') {
        // Cover keyboard entry independently of the pointer -> first key sequence.
        await el.focus()
        await press('Shift+Tab')
        await press('Tab')
        await check(name, el, 'keyboard', 'keyboard')
        await el.click()
        await check(name, el, 'click')
        await press(key)
        await check(name, el, 'key')
        await press('ArrowLeft')
        await check(name, el, 'caret')
        await press('ArrowRight')
        await press('Backspace')
        await check(name, el, 'delete')
      }
      const desk = field('.search input')
      await edit('desk.search', desk)
      await desk.fill('')
      await press(mod + '+k')
      const compare = field('.pass-find input')
      await compare.waitFor()
      await check('compare', compare, 'shortcut')
      await edit('compare', compare)
      await press('Escape')
      await click(t('新建课题', 'New collection'))
      await edit('collection', field('dialog .field input'))
      await press('Escape')
      await click(t('设置', 'Settings'))
      const nav = (name) => p.locator('.settings nav').getByRole('button', { name, exact: true }).click()
      await nav('Zotero')
      if (!before) await click(t('检索 Zotero', 'Find in Zotero'))
      await edit('settings.zotero', field('.settings .field input'))
      await nav(t('帮助与反馈', 'Help & feedback'))
      await edit('settings.feedback', field('.settings textarea'))
      await nav('CLI · MCP')
      await click(t('启用本机接口', 'Enable local tools'))
      await click(t('查看配置', 'Show setup'))
      await field('.settings textarea[readonly]').waitFor()
      for (const [i, el] of (await p.locator('.settings textarea[readonly]').all()).entries()) {
        await el.click()
        await press('ArrowLeft')
        await check('settings.readonly.' + i, el, 'caret')
      }
      const setupLabels = await p
        .locator('.settings textarea[readonly]')
        .evaluateAll((fields) => fields.map((item) => item.labels[0].innerText.trim()))
      assert.deepEqual(setupLabels, [
        'Codex · TOML',
        'MCP · JSON',
        t('CLI 路径', 'CLI path'),
        t('Skill 目录', 'Skill folder'),
      ])
      await click(t('断开', 'Disconnect'))
      await nav(t('模型服务', 'AI providers'))
      await click(t('自备 API', 'API key'))
      for (const [i, id] of ['url', 'password', 'model'].entries())
        await edit('settings.' + id, p.locator('.settings .field input').nth(i))
      await press('Escape')
      await openPractice(p)
      await field('.page[data-ready=true][data-page="1"]').waitFor()
      await tool('note')
      const title = field('.noteTitle'),
        body = field('.editor')
      await edit('notes.title', title)
      await title.fill('')
      await edit('notes.body', body)
      await shot('empty')
      await title.click()
      await press('Tab')
      await check('notes.body', body, 'tab', 'keyboard')
      await press('b')
      await check('notes.body', body, 'tab-typing', 'keyboard')
      await press('Backspace')
      await press('Shift+Tab')
      await check('notes.title', title, 'back-tab', 'keyboard')
      await body.click()
      const cdp = await p.context().newCDPSession(p)
      await cdp.send('Input.imeSetComposition', { text: 'yuedu', selectionStart: 5, selectionEnd: 5 })
      await check('notes.body', body, 'composition')
      await cdp.send('Input.insertText', { text: '阅读' })
      await cdp.detach()
      assert((await body.innerText()).includes('阅读'))
      await check('notes.body', body, 'commit')
      await p.keyboard.insertText('笔记')
      await press('Enter')
      await p.keyboard.insertText('图 2 说明返回原文的速度有变化。')
      await p.keyboard.type(' Fig. 2')
      await check('notes.body', body, 'multiline')
      await shot('writing')
      await press(mod + '+a')
      await check('notes.body', body, 'shortcut')
      await press('End')
      await check('notes.body', body, 'end')
      await press('ArrowRight')
      await p.keyboard.insertText(' https://example.org/' + 'research'.repeat(65))
      await check('notes.body', body, 'long')
      assert(await body.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
      await shot('long')
      await p.emulateMedia({ forcedColors: 'active' })
      assert(
        await body.evaluate(
          (el) =>
            matchMedia('(forced-colors: active)').matches &&
            getComputedStyle(el).outlineStyle === 'solid' &&
            parseFloat(getComputedStyle(el).outlineWidth) >= 2,
        ),
      )
      await p.emulateMedia({ forcedColors: 'none' })
      await check('notes.body', body, 'restore')
      await edit('pdf.page', field('.pageNav input'), '1')
      await press(mod + '+f')
      await edit('pdf.find', field('.drawer input'))
      await press('Escape')
      await press(mod + '+l')
      const lens = field('.lens-field textarea')
      await lens.waitFor()
      await p.waitForFunction(() => document.activeElement.matches('.lens-field textarea'))
      await check('lens.words', lens, 'shortcut')
      await edit('lens.words', lens)
      await p.keyboard.type('evidence')
      await shot('words', '.lens-entry')
      await click(t('跨篇收藏', 'Saved across papers'))
      await edit('lens.saved', lens)
      await field('[data-mode=paper]').click()
      await click(t('翻译设置', 'Translation settings'))
      await edit('paper.glossary', field('.pv-options:popover-open textarea'))
      await press('Escape')
      await tool('chat')
      await edit('chat', field('.composer textarea'))
      await tool('vision')
      await field('.crop img').waitFor()
      await click(t('展开图表索引', 'Browse sources'))
      await edit('figure.search', field('.v-index input[type=search]'))
      await edit('figure.page', field('.v-tools input[type=number]'), '1')
      await press('Escape')
      await click(t('图表选项', 'Figure options'))
      await edit('figure.caption', field('input.v-field'))
      await press('Escape')
      await click(t('返回书桌', 'Back to desk'))
      await practiceBook(p)
        .getByRole('button', { name: t('管理论文', 'Manage paper'), exact: true })
        .click()
      for (const [i, id] of ['title', 'author', 'subtitle'].entries())
        await edit('paper.' + id, p.locator('dialog .field input').nth(i))
      await press('Escape')
      // A deliberately incomplete local file opens the same recovery field as a password prompt.
      await field('input[type=file]').setInputFiles({
        name: 'incomplete.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-1.7\n'),
      })
      await edit('pdf.password', field('.empty input[type=password]'))
      console.log(
        lang,
        new Set(log.checks.map((c) => c.name)).size,
        'fields',
        log.checks.length,
        'checks',
        log.issues.length,
        'issues',
      )
      assert.deepEqual(log.errors, [])
    },
    { lang },
  )
}
async function main() {
  try {
    for (const lang of ['zh', 'en']) await run(lang)
    const issues = report.runs.flatMap((r) => r.issues)
    if (before)
      assert(
        report.runs.every((r) =>
          r.checks.some((c) => c.name === 'notes.body' && c.step === 'key' && c.focus.width === 2),
        ),
      )
    else assert.deepEqual(issues, [])
    report.passed = !issues.length
  } finally {
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n')
  }
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
