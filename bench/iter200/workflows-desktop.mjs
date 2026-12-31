// Run from the candidate checkout. Use two built, trusted development apps.
// No credentials, model calls, recordings or output text are collected here.
import { _electron } from 'playwright'
import { PDFDocument } from 'pdf-lib'
import { join, resolve } from 'node:path'
import { mkdirSync, mkdtempSync, rmSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { setTimeout as pause } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import focus from '../../tests/desktop-window.cjs'
import fixtures from '../../tests/practice.cjs'
const roots = [resolve(process.argv[2]), resolve('.')]
const n = Number(process.argv[3] || 6)
const apps = roots.map((root) =>
  createHash('sha256')
    .update(readFileSync(join(root, 'dist/app.js')))
    .digest('hex'),
)
assert.notEqual(...apps)
const scratch = resolve('tmp/iter200')
mkdirSync(scratch, { recursive: true })
const file = join(scratch, 'desktop-workflows.json')

async function run(entry) {
  const home = mkdtempSync(join(scratch, 'session-'))
  const durations = {}
  const errors = []
  let app, p
  const button = (name) => p.getByRole('button', { name, exact: true }).first()
  const click = (name) => button(name).click()
  const tool = (name) => p.locator('[data-tool="' + name + '"]').click()
  const ready = (num) => p.locator('.page[data-ready=true][data-page="' + num + '"]').waitFor()
  const visible = (selector) => p.locator(selector).first().waitFor()
  const done = async (ext) => {
    for (let i = 0; i < 500; i++) {
      const f = readdirSync(home).find((name) => name.endsWith(ext))
      if (f) {
        const data = readFileSync(join(home, f))
        if (ext.endsWith('.pdf') ? data.subarray(-40).includes('%%EOF') : data.length > 0) return data
      }
      await pause(20)
    }
    throw Error('Missing ' + ext)
  }
  async function record(name, work) {
    const started = performance.now()
    try {
      await work()
      await p.evaluate(
        () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok()))),
      )
      durations[name] = +(performance.now() - started).toFixed(2)
    } catch (e) {
      console.error('Stopped during', name)
      throw e
    }
  }
  async function enter() {
    app = await _electron.launch({ args: [entry], env: { ...process.env, PV_LANG: 'en', PV_HOME: home } })
    p = await app.firstWindow()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 840))
    p.setDefaultTimeout(8500)
    p.on('pageerror', () => errors.push('renderer error'))
    p.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push('network')
    })
    await p.context().setOffline(true)
    await focus(app, p)
    await app.evaluate(({ dialog }, dir) => {
      dialog.showSaveDialog = async (_win, options) => ({
        filePath: dir + '/' + options.defaultPath,
        canceled: false,
      })
    }, home)
  }
  async function select(length) {
    await p.evaluate((n) => {
      const target = [...document.querySelectorAll('.page[data-page="1"] span')].find((s) =>
        s.textContent.includes('A return anchor'),
      )
      const range = new Range()
      range.setStart(target.firstChild, 0)
      range.setEnd(target.firstChild, n)
      const selection = getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
      target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
    }, length)
    await visible('.selection')
  }
  try {
    await record('全新书库启动至首启页', async () => {
      await enter()
      await visible('[data-skip-setup]')
    })
    await record('跳过配置进入书桌', async () => {
      await p.locator('[data-skip-setup]').click()
      await visible('.book .cover')
    })
    await record('导入至原文首屏', async () => {
      await fixtures.openPractice(p)
      await ready(1)
    })
    await record('查找正文至出现匹配', async () => {
      await p.keyboard.press(process.platform === 'darwin' ? 'Meta+f' : 'Control+f')
      await p.locator('.paper-find input').fill('anchor')
      await visible('.paper-find .result')
    })
    await p.locator('.paper-find').getByRole('button', { name: 'Close', exact: true }).click()
    await record('打开双语对照至可导出', async () => {
      await tool('translate')
      await click('Paper')
      await button('Bilingual PDF').waitFor()
    })
    let bytes
    await record('导出双语 PDF', async () => {
      await click('Bilingual PDF')
      bytes = await done('.pdf')
    })
    assert.equal((await PDFDocument.load(bytes)).getPageCount(), 4)
    await record('选区高亮落到原页', async () => {
      await select(1)
      await click('Gold highlight')
      await visible('.mark')
    })
    await click('Undo mark')
    await record('选区带出处引用至便笺', async () => {
      await select(34)
      await click('Quote in notes')
      await visible('.editor blockquote a')
    })
    await p.keyboard.insertText('Control group 核')
    await record('离开编辑器至图表预览', async () => {
      await tool('vision')
      await visible('.crop img')
    })
    await click('Pin')
    await record('图表切回便笺并读回编辑', async () => {
      await tool('note')
      await visible('.editor')
      assert.match(await p.locator('.editor').innerText(), /核/)
    })
    await record('导出 Markdown', async () => {
      await click('Export and history')
      await click('Markdown')
      bytes = await done('.md')
    })
    assert.match(bytes.toString(), /paperviz:\/\/open\//)
    assert.match(bytes.toString(), /核/)
    await record('导出便笺 PDF', async () => {
      await click('Export and history')
      await click('PDF')
      bytes = await done('Reading notes.pdf')
    })
    assert((await PDFDocument.load(bytes)).getPageCount() > 0)
    await record('打开研读助手输入框', async () => {
      await tool('chat')
      await visible('.composer textarea:visible')
    })
    await p.locator('.composer textarea:visible').fill('Draft')
    await tool('note')
    await visible('.editor')
    await record('切回问答并读回草稿', async () => {
      await tool('chat')
      await visible('.composer textarea:visible')
      assert.equal(await p.locator('.composer textarea:visible').inputValue(), 'Draft')
    })
    await tool('note')
    await visible('.editor')
    await record('按页码跳至第 3 页', async () => {
      const input = p.locator('.pageNav input')
      await input.fill('3')
      await input.press('Enter')
      await ready(3)
      assert.equal(await input.inputValue(), '3')
    })
    await pause(400)
    await record('回书桌至书目可用', async () => {
      await click('Back to desk')
      await fixtures.practiceBook(p).waitFor()
    })
    await record('新建课题夹', async () => {
      await click('New collection')
      await p.locator('dialog input').fill('Reading studies')
      await click('Save')
      await p.locator('.folder b').filter({ hasText: 'Reading studies' }).waitFor()
    })
    await record('中文界面切换完成', async () => {
      await click('简体中文')
      await button('English').waitFor()
    })
    await click('English')
    await click('Switch appearance')
    await app.close()
    app = null
    await record('重启至原书目可见', async () => {
      await enter()
      await fixtures.practiceBook(p).waitFor()
    })
    await record('重开论文并核对页码与便笺', async () => {
      await fixtures.practiceBook(p).locator('.cover').click()
      await ready(3)
      assert.equal(await p.locator('.pageNav input').inputValue(), '3')
      if (!(await p.locator('.editor').isVisible())) await tool('note')
      await visible('.editor')
      assert.match(await p.locator('.editor').innerText(), /核/)
    })
    assert.deepEqual(errors, [])
    return durations
  } finally {
    if (app) await app.close()
    rmSync(home, { recursive: true, force: true })
  }
}
const pairs = []
for (let i = 0; i < n; i++) {
  const pair = []
  for (const id of i % 2 ? [1, 0] : [0, 1]) {
    pair[id] = await run(roots[id])
    console.log('verified', i + 1, id)
  }
  pairs.push(pair)
  writeFileSync(file, JSON.stringify({ apps, unit: 'ms', pairs }, null, 2) + '\n')
}
