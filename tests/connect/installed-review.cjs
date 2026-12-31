'use strict'
const { openPractice, practiceOnly, practiceBook } = require('../practice.cjs')
const { install } = require('./install.cjs')
const fs = require('node:fs')
const path = require('node:path')
const { promisify } = require('node:util')
const { execFile } = require('node:child_process')
const assert = require('node:assert/strict')
const report = { recordedAt: new Date().toISOString(), checks: [], findings: [], errors: [] }
const ok = (s) => {
  report.checks.push(s)
  console.log('OK ' + s)
}
const problem = (s) => {
  report.findings.push(s)
  console.log('ISSUE ' + s)
}
async function review({ launch, root, sha256 }) {
  let { p, app } = await launch()
  report.dmg = sha256
  function observe() {
    p.on('pageerror', (e) => report.errors.push(e.message))
  }
  observe()
  const button = (s) => p.getByRole('button', { name: s, exact: true }).first()
  const click = (s) => button(s).click()
  const api = (op, d = {}) => p.evaluate(([op, d]) => window.pv.call(op, d), [op, d])
  const ready = async (num) => p.locator(`.page[data-ready=true][data-page="${num}"]`).waitFor()
  const nav = () => p.locator('.pageNav input[aria-label="Page"]')
  const tool = (k) => p.locator('[data-tool="' + k + '"]').click()
  const jump = async (n) => {
    await nav().fill(String(n))
    await nav().press('Enter')
    await p.waitForTimeout(400)
  }
  const drag = async () => {
    const span = p
      .locator('.page[data-page="1"] .textLayer span')
      .filter({ hasText: 'A return anchor' })
      .first()
    await span.scrollIntoViewIfNeeded()
    const b = await span.boundingBox()
    await p.mouse.move(b.x + 1, b.y + b.height / 2)
    await p.mouse.down()
    await p.mouse.move(b.x + b.width * 0.63, b.y + b.height / 2, { steps: 16 })
    await p.mouse.up()
    await p.locator('.selection').waitFor()
  }
  try {
    await openPractice(p)
    await ready(1)
    const id = practiceOnly((await api('list')).papers).id
    await drag()
    await click('Share selection with agent')
    await click('Settings')
    await click('CLI · MCP')
    await click('Enable local tools')
    await click('Show setup')
    const setup = await api('connect.setup')
    const cli = async (op, data = {}) => {
      const { stdout } = await promisify(execFile)(setup.command, [setup.cli, op, JSON.stringify(data)], {
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      })
      return JSON.parse(stdout)
    }
    const selection = await cli('selection')
    assert.equal(selection.paper, id)
    assert.match(selection.text, /return anchor/)
    const verified = await cli('verify', selection)
    assert.equal(verified.matched, true)
    ok('Native pointer drag, explicit sharing and installed CLI verified source on page 1')
    await cli('draft', { paper: id, body: 'A follow-up for tomorrow.' })
    await click('Close')
    await tool('note')
    await click('Accept draft')
    assert.match(await p.locator('.editor').innerText(), /A follow-up/)
    ok('External draft entered the note only after accepting')
    await click('New note')
    await p.locator('.noteTitle').fill('证据与判断')
    await p.locator('.editor').fill('核对数值')
    await p.keyboard.insertText('，最后一个字。')
    await tool('vision')
    await p.locator('.crop img').waitFor()
    await click('Browse sources')
    await p.getByLabel('Preview page', { exact: true }).fill('4')
    await click('Preview')
    await p.waitForTimeout(350)
    assert.equal(await nav().inputValue(), '1')
    await click('Close pane')
    await jump(4)
    if ((await nav().inputValue()) !== '4') problem('Page 4 jump reports a different page.')
    await click('More reading tools')
    await click('Previous location')
    await p.waitForTimeout(360)
    if ((await nav().inputValue()) !== '1') problem('Previous location failed after the page-4 detour.')
    await cli('open', { paper: id, page: 3, text: 'Table 1.' })
    await ready(3)
    await p.waitForTimeout(450)
    if ((await nav().inputValue()) !== '3') problem('Opening page 3 via the CLI landed on another page.')
    else ok('Temporary preview, jump history and external navigation')
    await tool('note')
    assert.match(await p.locator('.editor').innerText(), /最后一个字。/)
    const notes = p.getByLabel('All notes', { exact: true })
    await notes.click()
    await p.locator('.history-open').filter({hasText:'follow-up'}).click()
    assert.match(await p.locator('.editor').innerText(), /follow-up/)
    assert.doesNotMatch(await p.locator('.editor').innerText(), /最后一个字/)
    ok('Last Chinese character survived immediate panel switch and two drafts remained separate')
    await click('Settings')
    await click('CLI · MCP')
    await click('Clear selection')
    await p.waitForTimeout(200)
    await assert.rejects(() => cli('selection'))
    await click('Disconnect')
    await p.waitForTimeout(180)
    await assert.rejects(() => cli('search'))
    await click('Close')
    ok('Selection revocation and agent disconnect reject later CLI access')
    await tool('note')
    await p.keyboard.press('Meta+f')
    await p.locator('.drawer input').fill('explain')
    await p.locator('.drawer button.result').last().click()
    await p.waitForTimeout(400)
    if ((await nav().inputValue()) !== '4') problem('Search hit on page 4 reported another page.')
    else ok('Keyboard shortcut and text search')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(714, 544))
    await tool('note')
    await p.locator('.editor').waitFor()
    await click('New note')
    await p.locator('.editor').fill('I will resume here.')
    await p.keyboard.insertText('末')
    ;({ app, p } = await launch())
    observe()
    await practiceBook(p).locator('.cover').click()
    await p.locator('.editor').waitFor()
    assert.match(await p.locator('.editor').innerText(), /末/)
    ok('App quit immediately after narrow-window input. Last character recovered on relaunch')
    if ((await api('connect.status')).agent) problem('Agent authorization reappeared after restart.')
  } catch (e) {
    console.log(
      (
        await p
          .locator('body')
          .innerText()
          .catch(() => '')
      ).slice(-450),
    )
    throw e
  }
}
install(review)
  .catch((e) => {
    console.error(e.message)
    report.errors.push(e.message.split('\n')[0])
  })
  .finally(() => {
    report.passed = !report.findings.length && !report.errors.length
    if (!report.passed) process.exitCode = 1
    fs.writeFileSync(
      path.join(__dirname, '../../docs/connect/review.json'),
      JSON.stringify(report, null, 2) + '\n',
    )
  })
