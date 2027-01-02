'use strict'
// Offline, isolated profile. Pinned public ACL papers only, no account or model requests.
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { launch, binary } = require('../nightly/fixture.cjs')
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const dir = 'tmp/site-v1'
const out = dir + '/screens'
const docs = [
  [
    '2020.acl-main.119',
    '72f46e741d698d52dcb41a91351851b3c7d81f28d9dec61ecc0ebf1571892b15',
    'AMR Parsing',
    'Cai & Lam',
    2,
  ],
  [
    'P18-1031',
    '357805f5bbe6b0672e9cceabce4ccbdcb09943d7e1d567de0cea1f593aca1352',
    'ULMFiT',
    'Howard & Ruder',
    2,
  ],
  [
    'N18-1202',
    '7539c5dbcabadd66a3096dd59cb4275e5ce1c44a1161d5775cea38bdd0914e23',
    'ELMo',
    'Peters et al.',
    1,
  ],
  [
    'P19-1285',
    '2438bdcddc0db3328a78d108df6438c180f97ef6a12c555eb10a5d6e0e4d734b',
    'Transformer-XL',
    'Dai et al.',
    1,
  ],
  [
    '2020.acl-main.703',
    '3562c723fe7bebb8b362533122b3ca5c065037c8e8d67460654cf3740652bb59',
    'BART',
    'Lewis et al.',
    2,
  ],
  [
    'N19-1423',
    '987545ffb087f1ece898142c403a516baeabeb70ce19089397fac6f7db12c3d4',
    'BERT',
    'Devlin et al.',
    0,
  ],
]
assert(binary, 'PV_APP must point to the installed macOS app')
const report = {
  version: require('../../package.json').version,
  packaged: true,
  asar: hash(fs.readFileSync(path.resolve(path.dirname(binary), '../Resources/app.asar'))),
  sources: Object.fromEntries(docs.map(([acl, digest]) => [acl, digest])),
  screens: {},
}
async function run(lang) {
  const t = (a, b) => (lang === 'zh' ? a : b)
  const { p, app, home, api, errors, shot, tool, ready, runtime, click } = await launch({
    lang,
    width: 1440,
    height: 900,
    skip: false,
  })
  const save = async (name) => {
    const file = lang + '-' + name + '.png'
    const raw = await p.locator('.app').innerText()
    assert(
      !raw.includes(home) && !/(?:\/Users\/|\/home\/|\/private\/var\/|@gmail\.com)/i.test(raw),
      'Profile path in ' + file,
    )
    await shot(out + '/' + file)
    const bytes = fs.readFileSync(out + '/' + file)
    assert.equal(bytes.readUInt32BE(16), 1440)
    assert.equal(bytes.readUInt32BE(20), 869)
    report.screens[file] = hash(bytes)
    console.log(file)
  }
  const page = async (n) => {
    const input = p.locator('.pageNav input')
    await input.fill(String(n))
    await input.press('Enter')
    await ready(n)
    await p.waitForTimeout(490)
  }
  const select = async (n, term) => {
    await p
      .locator('.page[data-page="' + n + '"] .textLayer span')
      .filter({ hasText: term })
      .first()
      .evaluate((s, term) => {
        const r = new Range()
        const index = s.firstChild.data.indexOf(term)
        r.setStart(s.firstChild, index)
        r.setEnd(s.firstChild, index + term.length)
        getSelection().removeAllRanges()
        getSelection().addRange(r)
        s.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
      }, term)
    await p.locator('.selection').waitFor()
  }
  try {
    assert.equal(runtime.version, report.version)
    await p.setViewportSize({ width: 1440, height: 869 })
    await p.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
    await p.locator('.pv-welcome').waitFor()
    await save('welcome')
    await p.locator('.pv-welcome .primary').first().click()
    await p.locator('.skin.light').click()
    await save('space')
    await p.locator('.pv-welcome footer .primary').click()
    await p.waitForTimeout(400)
    await save('agent')
    await p.locator('[data-skip-setup]').click()
    await require('../first-welcome.cjs')(p)
    const lib = await api('list')
    assert.equal(lib.papers.length, 1)
    assert(lib.papers[0].metadata.guide)
    await api('organize', { ids: [lib.papers[0].id], action: 'trash' })
    const colors = ['#51695c', '#8c5940', '#4d627e', '#81545b']
    const folders = t(
      ['预训练模型', '上下文表示', '下游任务'],
      ['Pretraining', 'Context', 'Applications'],
    ).map((name, i) => ({ id: 'topic-' + i, name, color: colors[i] }))
    await api('setting', { key: 'folders', value: folders })
    const input = p.locator('input[type=file][accept=".pdf"][multiple]')
    const files = docs.map(([id, sha]) => {
      const file = path.resolve(dir, id + '.pdf')
      assert.equal(hash(fs.readFileSync(file)), sha)
      return file
    })
    await input.setInputFiles(files)
    await p
      .locator('.book')
      .nth(docs.length - 1)
      .waitFor({ timeout: 30000 })
    for (const [, id, title, author, topic] of docs) {
      await api('patch', {
        id,
        patch: { title, author, metadata: { manual: true, folder: folders[topic].id } },
      })
    }
    await p.reload()
    await p.locator('.cover').filter({ hasText: 'BERT' }).first().click()
    await ready(1)
    await page(3)
    await tool('vision')
    await p.locator('.vision .crop img').first().waitFor()
    await p.waitForTimeout(540)
    assert.equal(await p.locator('.v-index-trigger b').innerText(), 'Figure 1')

    await p
      .locator('.vision')
      .getByRole('button', { name: t('引用到便笺', 'Quote in notes'), exact: true })
      .first()
      .click()
    await p.locator('.editor').waitFor()
    await p.waitForTimeout(250)
    await p.locator('.editor').focus()
    await p.keyboard.press('Meta+ArrowDown')
    await p.keyboard.insertText(
      t(
        '预训练有两道题。补全被遮住的词，判断下一句是否紧接上文。',
        'Two tasks in pretraining — recover the masked tokens and predict whether the next sentence follows.',
      ),
    )
    await p.keyboard.press('Enter')
    await p.keyboard.insertText(
      t(
        '去掉第二道，哪些任务受影响最大？对照第 8 页表 5 的前两行。',
        'What changes if we drop the second task? Compare the first two rows of Table 5 on page 8.',
      ),
    )
    await p
      .getByLabel(t('便笺标题', 'Note title'), { exact: true })
      .fill(t('下一句预测，究竟学到了什么？', 'What does next sentence prediction teach BERT?'))
    await p.locator('.editor').focus()
    await p.keyboard.press('Meta+ArrowUp')
    await p.locator('.readerTop').click({ position: { x: 4, y: 4 } })
    assert((await p.locator('.editor blockquote a').first().innerText()).includes('3'))
    await save('note')
    await page(8)
    await tool('vision')
    await p.locator('.v-index-trigger').click()
    await p
      .locator('.v-index .v-ref')
      .filter({ hasText: /Table 5:/ })
      .first()
      .click()
    await p
      .locator('.v-caption')
      .filter({ hasText: /Table 5/ })
      .waitFor()
    await p.locator('.v-check').click()
    for (const v of ['84.4', '83.9'])
      await p
        .locator('.v-cell[title="' + v + '"]')
        .first()
        .click()
    await p.mouse.move(12, 20)
    await p.waitForTimeout(350)
    assert.deepEqual(await p.locator('.v-math b').allTextContents(), ['84.4', '83.9'])
    assert.equal(await p.locator('.v-math strong').innerText(), '= 0.5')
    await save('vision')
    await p.locator('.v-check').click()
    await p.locator('.v-ask').click()
    await p
      .locator('.composer textarea:visible')
      .fill(
        t(
          '表 5 里，SQuAD 的 F1 从 88.5 降到 77.8。能把这 10.7 分都归因于去掉下一句预测吗？请选出合适的对照组，并解释为什么。',
          'In Table 5, SQuAD F1 drops from 88.5 to 77.8. Can we attribute all 10.7 points to removing next sentence prediction? Which rows isolate that change, and why?',
        ),
      )
    await save('chat')
    await tool('translate')

    await select(8, 'bidirectional')
    await click(t('翻译选段', 'Translate selection'))
    await p.locator('.lens-result').first().waitFor()
    await save('translate')

    await p.locator('.readerTop button').first().click()
    await p.locator('.resume').waitFor()
    await save('desk')
    assert.deepEqual(errors, [])
  } catch (e) {
    await shot(dir + '/error.png')
    throw e
  } finally {
    await app.close()
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 3 })
  }
}
;(async () => {
  fs.mkdirSync(out, { recursive: true })
  for (const lang of ['zh', 'en']) await run(lang)
  report.passed = true
  fs.writeFileSync(out + '/capture.json', JSON.stringify(report, null, 2) + '\n')
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
