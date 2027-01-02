'use strict'
// Restart a real app in one disposable profile. Only the catalog and
// shell.openExternal are replaced, so no update or Star request leaves it.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { launch } = require('./nightly/fixture.cjs')
const version = require('../package.json').version
const feed = {
  ...require('../public/catalog.json'),
  news: {
    schema: 1,
    revision: 155,
    items: require('../site/news.example.json')
      .items.slice(0, 2)
      .map((item) => ({
        ...item,
        from: '2026-01-01T00:00:00Z',
        until: '2099-01-01T00:00:00Z',
      })),
  },
}
const output = process.env.PV_APP ? 'release/screens' : 'tmp/inbox'
fs.mkdirSync(output, { recursive: true })

async function run(lang) {
  const zh = lang === 'zh'
  const t = (cn, en) => (zh ? cn : en)
  const home = fs.realpathSync(fs.mkdtempSync(path.resolve('tmp/launch-')))
  // A previously cached announcement cannot displace the first welcome.
  if (!zh)
    fs.writeFileSync(path.join(home, 'inbox.json'), JSON.stringify({ cache: feed, checked: Date.now() }))
  const letterTitle = t('欢迎使用 PaperViz！', 'Welcome to PaperViz!')
  const pending = feed.news.items
  const target = pending[0]
  const title = target[lang].title
  const deleteText = t('删除通知', 'Delete notification')
  let session
  const start = async () => {
    if (session) {
      assert.deepEqual(session.errors, [])
      await session.app.close()
    }
    session = await launch({ home, lang, skip: false, width: zh ? 1120 : 730, height: zh ? 760 : 560 })
    const { p, app, runtime } = session
    assert.equal(runtime.version, version)
    await p.emulateMedia({ colorScheme: zh ? 'light' : 'dark', reducedMotion: 'reduce' })
    await app.evaluate(({ shell }, catalog) => {
      globalThis.fetch = async () => Response.json(catalog)
      globalThis.visits = []
      shell.openExternal = async (url) => globalThis.visits.push(url)
    }, feed)
    return session
  }
  try {
    const { p, click, api, app, shot } = await start()
    if (zh) {
      await click('开始设置')
      await click('继续')
      await click('豆包工作版')
      assert.equal(await p.locator('.pa-card').innerText(), '正在开发中，即将上线。')
      assert.equal(await p.locator('.pa-card :is(button,img,select,input)').count(), 0)
      await click('暂时跳过')
      await click('暂时跳过')
      await click('进入书桌')
    } else await p.locator('[data-skip-setup]').click()
    const welcome = p.getByRole('dialog', { name: letterTitle })
    await welcome.waitFor()
    assert.equal(await welcome.locator('p').count(), 4)
    await p.mouse.move(8, 8)
    const styles = await welcome.locator('.row button').evaluateAll((buttons) =>
      buttons.map((button) => {
        const css = getComputedStyle(button)
        return [css.color, css.backgroundColor, css.backgroundImage, css.boxShadow, css.fontWeight]
      }),
    )
    assert.equal(styles.length, 2)
    assert.deepEqual(styles[0], styles[1])
    assert.equal(styles[0][2], 'none')
    assert.equal(await p.locator('dialog[open]').count(), 1)
    assert(
      await welcome.evaluate(
        (el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight + 1,
      ),
    )
    assert.deepEqual(await app.evaluate(() => globalThis.visits), [])
    await shot(output + '/' + lang + '-letter.png')
    await welcome.locator('.pv-star').click()
    assert.deepEqual(await app.evaluate(() => globalThis.visits), ['https://github.com/ZEVIN17/PaperViz'])
    if (zh) {
      await welcome.getByRole('button', { name: '打开用户指南', exact: true }).click()
      await session.ready()
    } else await click('Start reading')
    await welcome.waitFor({ state: 'detached' })
    assert.equal((await api('inbox', { action: 'check' })).items.length, pending.length)
    assert.equal(await p.locator('dialog[open]').count(), 0)
    assert.equal((await api('init')).prefs.welcomePending, undefined)
    const next = await start()
    const dialog = next.p.getByRole('dialog', { name: t('消息中心', 'Inbox') })
    await dialog.waitFor()
    assert.equal(await next.p.locator('dialog[open]').count(), 1)
    const entry = dialog.locator('article').filter({ hasText: title })
    await entry.waitFor()
    const remove = entry.getByRole('button', { name: deleteText })
    await remove.waitFor()
    assert(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth))
    await next.shot(output + '/' + lang + '-startup.png')
    await remove.click()
    await entry.waitFor({ state: 'detached' })
    await next.click(t('撤销删除', 'Undo delete'))
    await remove.click()
    await entry.waitFor({ state: 'detached' })
    await next.p.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
    const last = await start()
    await last.p.locator('.pv-mail').waitFor()
    const status = await last.api('inbox', { action: 'check' })
    assert(status.removed.includes('notice:' + target.id))
    assert.equal(status.items.length, pending.length - 1)
    assert.equal(await last.p.locator('dialog[open]').count(), 0)
    await last.p.locator('.pv-mail').click()
    await last.p.getByText(pending[1][lang].title).waitFor()
    assert.equal(await last.p.getByText(title).count(), 0)
    await last.p.keyboard.press('Escape')
    const { packageNames, releases } = require('../desktop/news-format.cjs')
    const versionLabel = require('../desktop/version-label.cjs')
    const [major, minor] = version.split('.')
    const newer = major + '.' + (Number(minor) + 1) + '.0'
    const update = {
      ...feed,
      version: newer,
      downloads: packageNames(newer).map((name) => ({
        name,
        hash: 'c'.repeat(64),
        url: releases + '/download/' + versionLabel.tag(newer) + '/' + name,
      })),
    }
    await last.app.evaluate((_, catalog) => {
      globalThis.fetch = async () => Response.json(catalog)
    }, update)
    assert.equal((await last.api('inbox', { action: 'check' })).update.version, newer)
    assert.equal(await last.p.locator('dialog[open]').count(), 0)
    const release = await start()
    const releaseDialog = release.p.getByRole('dialog', { name: t('消息中心', 'Inbox') })
    await releaseDialog.waitFor()
    assert(
      (await releaseDialog.locator('article strong').first().innerText()).includes(versionLabel(newer)),
    )
    await release.p.keyboard.press('Escape')
    await releaseDialog.waitFor({ state: 'detached' })
    const again = await start()
    await again.p.locator('.pv-mail').waitFor()
    assert.equal(await again.p.locator('dialog[open]').count(), 0)
    await again.p.locator('.pv-mail').click()
    const item = again.p.locator('dialog article').filter({ hasText: versionLabel(newer) })
    await item.getByRole('button', { name: deleteText }).click()
    await item.waitFor({ state: 'detached' })
    const after = await again.api('inbox', { action: 'status' })
    assert(after.hasUpdate && !after.update)
    assert(after.removed.includes('release:' + newer))
    assert.deepEqual(again.errors, [])
    console.log(
      lang,
      last.runtime,
      'welcome once, GitHub target, non-interruption, 5 launches, public notices, delete, undo, refresh and version alerts passed',
    )
  } finally {
    await session?.app.close()
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 4 })
  }
}
run('zh')
  .then(() => run('en'))
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
