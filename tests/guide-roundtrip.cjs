'use strict'
// Exercise the built-in PDF, automatic Markdown and the app's URL handler.
// Do not register the protocol with the OS or start an external editor.
const fs = require('node:fs'),
  path = require('node:path')
const assert = require('node:assert/strict')
const { launch } = require('./nightly/fixture.cjs')
const output = process.env.PV_APP ? 'release/screens' : 'tmp/guide-loop'
fs.mkdirSync(output, { recursive: true })
async function run(lang) {
  const zh = lang === 'zh',
    t = (a, b) => (zh ? a : b)
  const { p, app, home, api, shot, errors, ready, tool, click, runtime } = await launch({
    lang,
    width: 1370,
    height: 840,
  })
  try {
    const item = (await api('connect.workspacePlans')).options[0]
    assert(item.root.startsWith(fs.realpathSync(home) + path.sep))
    const { vault } = await api('connect.workspaceEnable', {
      ticket: item.ticket,
      layout: 'flat',
      allow: true,
      zh,
    })
    await click(t('打开用户指南', 'Open user guide'))
    await ready()
    const go = async (n) => {
      const field = p.locator('.pageNav input')
      await field.fill(String(n))
      await field.press('Enter')
      await ready(n)
    }
    await go(5)
    await tool('vision')
    await p.locator('.vision .crop img').first().waitFor()
    await p.waitForTimeout(450)
    const label = await p.locator('.v-index-trigger b').innerText()
    assert.match(label, /(Figure|图)\s*1\b/i)
    await p.locator('.vision .v-quote').first().click()
    const editor = p.locator('.editor')
    await editor.locator('a[href*="page=5"]').first().waitFor()
    const note = t('快了五秒。理解得更好吗？', 'Five seconds faster. Did comprehension improve?')
    await editor.focus()
    await p.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
    await p.keyboard.press('Enter')
    await p.keyboard.insertText(note)
    await shot(output + '/' + lang + '-guide-note.png')
    let md = '',
      file
    for (let i = 0; i < 70 && !md.includes(note); i++) {
      await p.waitForTimeout(200)
      const status = (await api('connect.mirrorStatus')).items.find((i) => i.note && i.state === 'synced')
      if (status) {
        file = path.join(vault, status.note)
        if (fs.existsSync(file)) md = fs.readFileSync(file, 'utf8')
      }
    }
    assert(md.includes(note), 'Automatic mirror did not receive the note')
    assert(md.includes('paperviz-id:'))
    const image = md.match(/Images\/([a-f0-9]{64})\.(?:png|jpg)/)
    assert(image, 'Expected an embedded figure in the Markdown')
    const bytes = fs.readFileSync(path.join(vault, 'PaperViz', image[0]))
    assert.equal(require('node:crypto').hash('sha256', bytes), image[1])
    const url = md.slice(md.indexOf('Images/')).match(/paperviz:\/\/open\/[a-f0-9]{64}\?page=5[^)]*/)?.[0]
    assert(url, 'Expected a page citation in the note body')
    await go(2)
    await p.waitForFunction(() => document.querySelector('.pageNav input')?.value === '2')
    await app.evaluate(({ app }, url) => app.emit('open-url', { preventDefault() {} }, url), url)
    await p.waitForFunction(() => document.querySelector('.pageNav input')?.value === '5')
    await ready(5)
    assert.deepEqual(errors, [])
    console.log(
      lang,
      runtime.version,
      runtime.packaged,
      'Figure 1 → note → auto Markdown → open-url → page 5',
    )
  } catch (e) {
    console.error((await p.locator('.v-index-trigger,.editor').allTextContents()).join(' ').slice(-200))
    await shot(output + '/' + lang + '-guide-failure.png')
    throw e
  } finally {
    await app.close()
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 4 })
  }
}
run('zh')
  .then(() => run('en'))
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
