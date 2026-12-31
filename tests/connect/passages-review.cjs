'use strict'
// Real Electron keyboard and accessibility-tree review, two generated documents.
// No operating system screen reader, system setting or user's clipboard is touched.
const fs = require('node:fs'),
  path = require('node:path')
const assert = require('node:assert/strict')
const { PDFDocument } = require('pdf-lib')
const { withReader, installed, artifact } = require('./dev.cjs')
const dir = path.resolve(__dirname, '../../docs/connect')
const report = {
  recordedAt: new Date().toISOString(),
  build: installed ? 'macOS DMG' : 'development',
  runs: [],
  issues: [],
}
async function exercise(lang) {
  const dark = lang === 'zh'
  const run = { lang, states: [], keyboard: [] }
  report.runs.push(run)
  const t = (zh, en) => (dark ? zh : en)
  const check = (value, name) => {
    ;(value ? run.keyboard : report.issues).push(name)
    if (!value) console.log(lang, 'issue', name)
  }
  await withReader(
    async ({ app, api, p, root, dmg }) => {
      report.dmg = dmg
      await app.evaluate(({ BrowserWindow }, dark) => {
        const win = BrowserWindow.getAllWindows()[0]
        win.setContentSize(...(dark ? [1030, 740] : [1290, 844]))
        win.webContents.setZoomFactor(dark ? 1.25 : 1)
      }, dark)
      await p.emulateMedia({ colorScheme: dark ? 'dark' : 'light' })
      const script = fs.readFileSync(
        require.resolve('axe-core/axe.min.js', {
          paths: [path.resolve(root, 'site/.env-qa'), path.resolve(root, '../../site/.env-qa')],
        }),
        'utf8',
      )
      await p.evaluate(script)
      const errors = []
      p.on('pageerror', (e) => errors.push(e.message))
      async function audit(state, screenshot = false) {
        await p.waitForTimeout(300)
        const r = await p.evaluate(async () => {
          const { violations, passes } = await axe.run('dialog', {
            runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
          })
          const elements = [
            ...document.querySelectorAll('dialog,.passages,.pass-line,.pass-hits,.pass-card,.pass-keys'),
          ]
          return {
            passes: passes.length,
            violations: violations.map((v) => ({
              rule: v.id,
              first: v.nodes.at(0)?.target,
              why: v.nodes.at(0)?.failureSummary,
            })),
            overflow: elements.filter((e) => e.scrollWidth > e.clientWidth + 3).map((e) => e.className),
            height: innerHeight,
            width: innerWidth,
          }
        })
        run.states.push({ state, ...r })
        if (r.violations.length || r.overflow.length) {
          report.issues.push({ lang, state, violations: r.violations, overflow: r.overflow })
          console.log(lang, state, JSON.stringify(r).slice(0, 550))
        }
        if (screenshot) {
          const data = await app.evaluate(async ({ BrowserWindow }) =>
            (await BrowserWindow.getAllWindows()[0].webContents.capturePage())
              .resize({ width: 1040 })
              .toJPEG(84)
              .toString('base64'),
          )
          fs.writeFileSync(
            path.join(dir, artifact('passages-' + lang + '-' + state + '.jpg')),
            Buffer.from(data, 'base64'),
          )
        }
      }
      for (const [name, verb, count] of [
        ['Cross-paper navigation', 'weakens', 41],
        ['Independent comparison', 'strengthens', 2],
      ]) {
        const doc = await PDFDocument.create()
        const pages = []
        for (let i = 1; i <= count; i++) {
          const page = doc.addPage([612, 792])
          const body =
            'The navigation anchor ' + verb + ' recall in a synthetic contrast on page ' + i + '.'
          page.drawText(body, { size: 13, x: 36, y: 665 })
          pages.push({ num: i, body, blocks: [{ x: 0.06, y: 0.14, bottom: 0.17, w: 0.82, text: body }] })
        }
        const paper = await api('import', { name: name + '.pdf', bytes: Array.from(await doc.save()) })
        await api('indexBatch', { id: paper.id, items: pages })
      }
      const input = p.getByRole('combobox', { name: t('检索论文原文', 'Search original passages') })
      const field = p.locator('input[type=search]').first()
      const trigger = p.getByRole('button', { name: /跨篇对读|Compare passages/ }).first()
      await trigger.focus()
      await p.keyboard.press(dark ? 'Control+k' : 'Meta+k')
      await input.waitFor()
      const focused = async (node) => node.evaluate((el) => el === document.activeElement)
      check(await focused(input), 'Opens focused from the keyboard')
      await audit('empty')
      await input.fill('anchor')
      const list = p.locator('#pass-list')
      const options = list.locator('.pass-source[role=gridcell]')
      await options.nth(39).waitFor()
      check((await options.count()) === 40, 'First page has 40 results')
      const tree = await list.ariaSnapshot()
      check(
        tree.includes('gridcell') && tree.includes('row'),
        'Rows and grid cells in the accessibility tree',
      )
      check(
        (await input.getAttribute('aria-haspopup')) === 'grid' &&
          /Shift/.test(await input.getAttribute('aria-description')),
        'Grid and keyboard hint exposed to assistive technology',
      )
      await audit('list')
      await input.press('Shift+Enter')
      await input.press('ArrowDown')
      check(
        (await input.getAttribute('aria-activedescendant')) === 'hit-1',
        'Arrow key updates active descendant',
      )
      await input.press('ArrowDown')
      await input.press('Shift+Enter')
      await p.locator('.pass-card').nth(1).waitFor()
      check(await focused(input), 'Focus held during comparison')
      await audit('pair', true)
      const cards = await p.locator('.pass-card').allTextContents()
      check(
        cards[0] !== cards[1] &&
          cards.some((x) => x.includes('weakens')) &&
          cards.some((x) => x.includes('strengthens')),
        'Two separate papers pinned',
      )
      await p.getByRole('button', { name: t('后一组', 'More results') }).click()
      await p.waitForFunction(
        () => document.querySelectorAll('#pass-list .pass-source[role=gridcell]').length === 3,
      )
      check(await focused(input), 'Focus returns to search after pagination')
      await input.fill('no-match-in-fixture')
      await p
        .getByText(t('未找到原文，试试更短的词', 'No matches. Try a shorter phrase.'), { exact: true })
        .waitFor()
      check((await p.locator('.pass-card').count()) === 2, 'Pins persist across searches')
      await audit('unmatched')
      await input.press('Escape')
      await p.waitForTimeout(250)
      run.firstEscape = {
        closed: !(await input.isVisible()),
        cleared: (await input.isVisible()) ? !(await input.inputValue()) : undefined,
      }
      check(run.firstEscape.closed, 'One Escape closes the comparison')
      if (await input.isVisible()) await input.press('Escape')
      await p.locator('dialog').waitFor({ state: 'detached' })
      check(await focused(trigger), 'Escape restored keyboard focus')
      await trigger.click()
      await p.locator('.pass-card').nth(1).waitFor()
      await p.locator('.pass-card button').first().click()
      await p.locator('dialog').waitFor({ state: 'detached' })
      await p.locator('.page[data-ready=true]').first().waitFor()
      check((await p.locator('dialog').count()) === 0, 'First source opened')
      await p.keyboard.press('Control+k')
      await p.locator('.pass-card').nth(1).waitFor()
      await p.locator('.pass-card').nth(1).locator('button').first().click()
      await p.locator('dialog').waitFor({ state: 'detached' })
      await p.locator('.page[data-ready=true]').first().waitFor()
      check((await p.locator('dialog').count()) === 0, 'Second source opened')
      check(!errors.length, 'No rendering exceptions')
      console.log(lang, run.keyboard.length, 'checks', run.firstEscape)
    },
    { lang, fresh: true },
  )
}
;(async () => {
  for (const l of ['en', 'zh']) await exercise(l)
  report.passed = !report.issues.length
  fs.writeFileSync(path.join(dir, artifact('passages.json')), JSON.stringify(report, null, 2) + '\n')
  if (!report.passed) process.exitCode = 1
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
