const { launch, root, binary } = require('./fixture.cjs')
const path = require('node:path'),
  fs = require('node:fs'),
  assert = require('node:assert/strict')
const dir = path.join(root, 'evidence/nightly', binary ? 'installed-guide' : 'guide')
fs.mkdirSync(dir, { recursive: true })
const stats = { at: new Date().toISOString(), checks: [] }
const verify = (truth, reason) => {
  assert(truth, reason)
  stats.checks.push(reason)
}
async function run() {
  const { p, app, api, ready, click, shot, home, errors, runtime } = await launch()
  stats.runtime = runtime
  try {
    const lib = await api('list')
    const paper = lib.papers[0].id
    verify(
      lib.papers.length === 1 &&
        lib.papers[0].metadata.guide &&
        !lib.papers[0].metadata.page &&
        lib.folders.length === 1 &&
        lib.papers[0].metadata.folder === lib.folders[0].id,
      'Setup skipped → exactly one unread guide in a starter collection',
    )
    await shot(path.join(dir, 'starter.png'))
    await p.locator('.folder button').first().click()
    await p.locator('.cover').click()
    await ready()
    await p.locator('.page[data-page="1"] .pdf-jump').first().waitFor()
    verify(
      (await p.locator('.page[data-page="1"] .pdf-jump').count()) === 10,
      'Live internal destinations for all ten chapters',
    )
    await shot(path.join(dir, 'cover.png'))
    const link = p.locator('.pdf-jump[data-target="5"]')
    await link.scrollIntoViewIfNeeded()
    const r = await link.boundingBox()
    await p.mouse.click(r.x + r.width / 2, r.y + r.height / 2)
    const at = async (n) => {
      await ready(n)
      await p.waitForFunction((n) => +document.querySelector('.pageNav input').value === n, n)
    }
    await at(5)
    verify(
      (await p.locator('.page[data-page="5"] .textLayer').innerText()).includes('12'),
      'Pointer reached the exercise page',
    )
    await p.keyboard.press('Alt+ArrowLeft')
    await at(1)
    const six = p.locator('.pdf-jump[data-target="6"]')
    await six.focus()
    await p.keyboard.press('Enter')
    await at(6)
    verify(true, 'Back and keyboard navigation preserved the original page')
    await p.keyboard.press('Alt+ArrowLeft')
    await at(1)
    const selection = await p.evaluate(() => {
      const span = [...document.querySelectorAll('.page[data-page="1"] .textLayer span')].find((s) =>
        s.textContent.includes('Finding a sentence'),
      )
      const range = document.createRange()
      range.selectNodeContents(span)
      getSelection().removeAllRanges()
      getSelection().addRange(range)
      span.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
      return span.textContent
    })
    await click('引用到便笺')
    const source = p.locator('.editor blockquote a').first()
    await source.waitFor()
    verify(
      (await p.locator('.editor').innerText()).includes(selection) &&
        (await source.getAttribute('href')).includes(paper + '?page=1'),
      'The first exercise creates a traced note immediately',
    )
    const nav = p.locator('.pageNav input')
    await nav.fill('5')
    await nav.press('Enter')
    await at(5)
    await source.click()
    await at(1)
    verify(true, 'Clicking the quote returns to its actual source')
    await shot(path.join(dir, 'exercise.png'))
    await click('返回书桌')
    await p.locator('.cover').waitFor()
    await click('打开用户指南')
    await at(1)
    verify(
      (await api('list')).papers.length === 1 &&
        (await api('entries', { paper, kind: 'note' })).length === 1,
      'Guide reopens from footer with the same notes and identity',
    )
    verify(!errors.length, 'No renderer errors or web traffic')
    fs.writeFileSync(path.join(dir, 'exercise.json'), JSON.stringify(stats, null, 2) + '\n')
    console.log(stats)
  } catch (e) {
    console.log(errors, stats)
    await p.screenshot({ path: 'tmp/pdfs/guide-exercise-fail.png', scale: 'css' })
    throw e
  } finally {
    await app.close()
    fs.rmSync(home, { recursive: true, force: true })
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
