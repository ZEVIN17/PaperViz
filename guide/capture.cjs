// Illustrations of the desktop controls, captured offline using only this guide.
// The notes and unsent questions are teaching examples created for these screens.
const { launch, root } = require('../tests/nightly/fixture.cjs')
const path = require('node:path')
const fs = require('node:fs')
const assert = require('node:assert/strict')
async function collect(lang) {
  const { app, home, p, click, ready, tool, api, shot, errors } = await launch({ lang, height: 790 })
  const t = (zh, en) => (lang === 'zh' ? zh : en)
  const capture = async (k) => {
    const file = path.join(root, 'guide/assets/' + lang + '-' + k + '.png')
    if (k === 'figure') await shot(file)
    else {
      // Fit the entire four-icon rail in the side panel illustration.
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 590))
      await p.mouse.move(11, 12)
      await p.waitForTimeout(360)
      const side = await p.locator('.side').boundingBox()
      const x = Math.floor(side.x),
        width = 1360 - x
      await p.screenshot({
        path: file,
        scale: 'css',
        clip: { x, y: Math.floor(side.y), width, height: Math.ceil((width * 307) / 560) },
      })
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 790))
    }
    console.log(lang, k)
  }
  try {
    const library = await api('list')
    assert.equal(library.folders.length, 1)
    const paper = library.papers[0].id
    for (const [i, [title, html, q]] of [
      [
        t('计时方法', 'Timing methods'),
        t('两种条件都从关掉图表开始计时。', 'Both intervals begin when the figure closes.'),
        t('倒计时从什么时候开始？', 'When does timing begin?'),
      ],
      [
        t('阅读理解', 'Comprehension'),
        t('增加一个简短的复述任务，记录事实错误。', 'Try a short retelling task and count factual errors.'),
        t('能否区分速度和理解？', 'Can we separate speed from understanding?'),
      ],
      [
        t('图表里的五秒', 'The five-second gap'),
        t(
          '两组中位数相差五秒。还要核对组间差异。',
          'The medians differ by five seconds. Check group differences.',
        ),
        t('表 1 两组有哪些差异？', 'How do the two groups differ in Table 1?'),
      ],
    ].entries()) {
      await api('save', { paper, kind: 'note', id: 'read' + i, value: { title, html, pinned: i === 0 } })
      await api('save', {
        paper,
        kind: 'chat',
        id: 'question' + i,
        value: { title, draft: q, messages: [] },
      })
    }
    await p.locator('.book .cover').click()
    await ready()
    const goto = async (n) => {
      const box = p.locator('.pageNav input')
      await box.fill('' + n)
      await box.press('Enter')
      await ready(n)
      await p.waitForTimeout(280)
    }
    await goto(3)
    const span = p
      .locator('.page[data-page="3"] .textLayer span')
      .filter({ hasText: 'comprehension' })
      .first()
    await span.evaluate((el) => {
      const a = el.textContent.indexOf('comprehension')
      const range = new Range()
      range.setStart(el.firstChild, a)
      range.setEnd(el.firstChild, a + 13)
      getSelection().removeAllRanges()
      getSelection().addRange(range)
      el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
    })
    await click(t('翻译选段', 'Translate selection'))
    await p.locator('.lens-result').first().waitFor()
    await p.waitForTimeout(380)
    await capture('reader')
    await goto(5)
    await tool('note')
    await click(t('便笺列表', 'All notes'))
    await p.locator('.history-row').nth(2).waitFor()
    await capture('notes')
    await tool('chat')
    await click(t('会话', 'Sessions'))
    await p.locator('.history-row:visible').nth(2).waitFor()
    await capture('chat')
    await tool('vision')
    await p.locator('.vision .crop img').waitFor()
    await capture('figure')
    console.log((await p.locator('.vision').innerText()).slice(0, 190))
    assert.deepEqual(errors, [])
  } catch (e) {
    console.log(errors)
    await p.screenshot({ path: 'tmp/pdfs/guide-problem.png', scale: 'css' })
    throw e
  } finally {
    await app.close()
    fs.rmSync(home, { recursive: true, force: true })
  }
}
;(async () => {
  for (const lang of ['zh', 'en']) await collect(lang)
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
