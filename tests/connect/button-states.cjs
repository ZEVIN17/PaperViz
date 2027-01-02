'use strict'
// Exercise real pointer-down, up, active and open states. Do not emulate a global keyboard mode.
const { openPractice } = require('../practice.cjs')
process.argv.push('--keep-setup')
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const { withReader, installed, artifact } = require('./dev.cjs')
const before = process.argv.includes('--baseline')
const report = {
  recordedAt: new Date().toISOString(),
  build: installed ? 'macOS DMG' : before ? 'development before review' : 'development',
  runs: [],
}
const out = path.join(
  __dirname,
  '../../docs/connect',
  artifact(before ? 'button-states-before.json' : 'button-states.json'),
)
async function run(lang) {
  const dark = lang === 'zh'
  const t = (zh, en) => (dark ? zh : en)
  const log = { lang, actions: [], issues: [], css: {}, errors: [], keyboard: [] }
  report.runs.push(log)
  await withReader(
    async ({ app, p, dmg, click }) => {
      report.dmg = dmg
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1370, 850))
      await p.emulateMedia({ colorScheme: dark ? 'dark' : 'light' })
      p.on('pageerror', (e) => log.errors.push(e.message))
      const button = (name) => p.getByRole('button', { name, exact: true }).first()
      const mode = (name) => p.locator('[data-mode="' + name + '"]')
      const tool = (id) => p.locator('[data-tool="' + id + '"]')
      const get = (s) => p.locator(s).first()
      const styleId = (value) => {
        const s = JSON.stringify(value)
        const found = Object.keys(log.css).find((k) => JSON.stringify(log.css[k]) === s)
        if (found) return found
        const id = String(Object.keys(log.css).length)
        log.css[id] = value
        return id
      }
      const capture = async (el, record, stage) => {
        const details = await el.evaluate((el) => {
          if (!el.isConnected) return null
          const sample = (node, pseudo) => {
            const css = getComputedStyle(node, pseudo)
            if (pseudo && css.content === 'none') return {}
            const border =
              css.borderTopWidth !== '0px' &&
              css.borderTopStyle !== 'none' &&
              !['transparent', 'rgba(0, 0, 0, 0)'].includes(css.borderTopColor)
            const outline = css.outlineStyle !== 'none' && css.outlineWidth !== '0px'
            const ring = css.boxShadow
              .split(/,\s+(?=[a-z])/)
              .filter((s) => s.match(/0px 0px 0px [1-9][\d.]*px/))
            return {
              ...(outline ? { outline: css.outline } : {}),
              ...(ring.length ? { ring } : {}),
              ...(border ? { border: css.borderTop } : {}),
              active: node.matches(':active'),
              selected: node.matches('.active,[aria-pressed=true],:open,[aria-expanded=true]'),
            }
          }
          const data = { input: document.documentElement.dataset.input, tag: el.tagName, node: sample(el) }
          for (const [name, source, pseudo] of [
            ['before', el, '::before'],
            ['after', el, '::after'],
            ['wrapper', el.parentElement],
            ['checked', el.querySelector('option:checked')],
          ]) {
            if (!source) continue
            const x = sample(source, pseudo)
            if (x.ring || x.outline || x.border) data[name] = x
          }
          return data
        })
        if (!details) return
        record[stage] = styleId(details)
        if (stage === 'idle') return
        if (details.input !== 'pointer') return
        for (const prop of ['node', 'before', 'after', 'checked', 'wrapper']) {
          const data = details[prop]
          const addedBorder =
            prop === 'node' &&
            data?.border &&
            data.selected &&
            data.border !== log.css[record.idle]?.node?.border
          if (!data?.outline && !data?.ring && !addedBorder) continue
          if (!log.issues.some((i) => i.name === record.name && i.target === prop))
            log.issues.push({ name: record.name, target: prop, stage, style: record[stage] })
        }
      }
      const action = async (name, locator, options = {}) => {
        const target = typeof locator === 'string' ? button(locator) : locator
        await target.waitFor()
        await target.scrollIntoViewIfNeeded()
        const el = await target.elementHandle(),
          b = await el.boundingBox()
        const record = { name }
        log.actions.push(record)
        await capture(el, record, 'idle')
        await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
        await p.mouse.down()
        await capture(el, record, 'down')
        await p.mouse.up()
        await capture(el, record, 'up')
        await p.waitForTimeout(215)
        await capture(el, record, 'settled')
        if (options.select && (await target.evaluate((el) => el.matches(':open')))) {
          const opt = target.locator('option:checked')
          if (await opt.isVisible())
            await opt.click({ timeout: 1800 }).catch(() => p.keyboard.press('Escape'))
          else await p.keyboard.press('Escape')
          await p.waitForTimeout(160)
          await capture(el, record, 'confirmed')
        }
      }
      const select = (s, loc) => action(s, loc, { select: true })
      const keyboard = async (name, el) => {
        await el.focus()
        await p.keyboard.press('Tab')
        await p.keyboard.press('Shift+Tab')
        const data = await p.evaluate(() => {
          const a = document.activeElement,
            css = getComputedStyle(a)
          return {
            tag: a.tagName,
            mode: document.documentElement.dataset.input,
            outline: css.outlineStyle,
            width: css.outlineWidth,
          }
        })
        log.keyboard.push({ name, ...data })
      }
      try {
        await action('setup.enter', t('开始设置', 'Get started'))
        await action('setup.theme', p.locator('.skin').nth(1))
        await action('setup.theme.return', p.locator('.skin').last())
        await action('setup.continue', t('继续', 'Continue'))
        await action('setup.local', t('本地模型', 'Local model'))
        await action('setup.api', t('自备 API', 'API key'))
        await action('setup.skip', get('[data-skip-setup]'))
        await require('../first-welcome.cjs')(p)
        await p.locator('.pv-welcome').waitFor({ state: 'hidden' })
        await action('desk.search', get('.search input'))
        await action('desk.settings', t('设置', 'Settings'))
        await select('settings.language', get('.settings select'))
        await keyboard('settings.language', get('.settings select'))
        await action('settings.providers', t('模型服务', 'AI providers'))
        await action('settings.local', t('本地模型', 'Local model'))
        await action('settings.obsidian', 'Obsidian')
        await action('settings.zotero', 'Zotero')
        await action('settings.agent', 'CLI · MCP')
        await action('settings.close', t('关闭', 'Close'))
        await action('desk.guide', p.locator('.book .cover'))
        await p.locator('.page[data-ready=true][data-page="1"]').waitFor()
        await button(t('返回书桌', 'Back to desk')).click()
        await openPractice(p)
        await p.locator('.page[data-ready=true][data-page="1"]').waitFor()
        await action('reader.find', t('查找', 'Search'))
        await action('reader.find.close', get('.drawer button'))
        await action('reader.page', get('.pageNav input'))
        await action('reader.zoom', get('.pv-menu:has(.zoom-value) > button'))
        await action('reader.zoom.apply', '125%')
        await action('reader.more', t('更多阅读工具', 'More reading tools'))
        await p.keyboard.press('Escape')
        await action('dock.translation', tool('translate'))
        await action('lens.words', mode('words'))
        await action('lens.text', get('.lens-field textarea'))
        await action('lens.paper', mode('paper'))
        await action('translation.sync', get('.lens-sync'))
        await action('translation.options', t('翻译设置', 'Translation settings'))
        await select('translation.language', get('.pv-options select'))
        await p.keyboard.press('Escape')
        await action('dock.chat', tool('chat'))
        await action('chat.new', t('新对话', 'New chat'))
        await action('chat.sessions', t('会话','Sessions'))
        await action('chat.resume', t('返回对话','Back to chat'))
        await select('chat.scope', get('.composer select'))
        await action('chat.input', get('.composer textarea'))
        await action('dock.notes', tool('note'))
        await action('note.new', t('新便笺', 'New note'))
        await action('note.choose', t('便笺列表','All notes'))
        await action('note.resume', t('返回编辑','Back to editor'))
        await select('note.size', get('.notebook select'))
        await action('note.more', t('导出与历史', 'Export and history'))
        await action('note.editor', get('.editor'))
        await action('dock.vision', tool('vision'))
        await p.locator('.crop img').waitFor()
        await action('vision.full', t('查看完整页', 'Show full page'))
        await action('vision.zoom', get('.v-header button[title="' + t('放大', 'Zoom in') + '"]'))
        await action('reader.side.close', t('收起', 'Close pane'))
        await keyboard('reader.find', button(t('查找', 'Search')))
        await action('reader.home', t('返回书桌', 'Back to desk'))
        await action('desk.unfiled', t('未归档', 'Unfiled'))
        await action('desk.all', t('全部', 'All'))
        await action('desk.layout', t('切换列表', 'Toggle list'))
      } catch (e) {
        console.error(
          log.actions.at(-1)?.name,
          await p
            .locator('body')
            .innerText()
            .then((t) => t.slice(-200)),
        )
        throw e
      } finally {
        console.log(
          lang,
          log.actions.length,
          log.issues.map((x) => x.name + ' ' + x.target),
          log.keyboard,
          log.errors,
        )
      }
      assert.deepEqual(log.errors, [])
      assert(log.keyboard.every((k) => k.mode === 'keyboard' && k.width !== '0px' && k.outline !== 'none'))
    },
    { lang, fresh: process.argv.includes('--fresh') },
  )
}
async function main() {
  try {
    for (const lang of before ? ['en'] : ['en', 'zh']) await run(lang)
    report.passed = report.runs.every((r) => r.issues.length === 0)
    if (!before) assert(report.passed, 'Unexpected flat ring or outline. Inspect the saved styles.')
  } finally {
    fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n')
  }
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
