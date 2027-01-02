'use strict'
const { launch } = require('./nightly/fixture.cjs')
const fs = require('node:fs'),
  path = require('node:path')
const assert = require('node:assert/strict')
const output = process.env.PV_APP ? 'release/screens' : 'tmp/inbox'
fs.mkdirSync(output, { recursive: true })
async function run(lang) {
  const en = lang === 'en'
  const t = (zh, enText) => (en ? enText : zh)
  const { p, app, api, home, click, errors, shot, runtime } = await launch({
    lang,
    width: en ? 800 : 1180,
    height: 780,
  })
  try {
    assert.equal(runtime.version, require('../package.json').version)
    await p.emulateMedia({ colorScheme: en ? 'dark' : 'light', reducedMotion: 'reduce' })
    const envelope = p.locator('.pv-mail')
    await envelope.waitFor()
    assert.equal(await p.locator('.pv-mail.unread').count(), 1)
    await envelope.press('Enter')
    const dialog = p.getByRole('dialog')
    await dialog.waitFor()
    const check = async () => {
      assert(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth + 1))
      assert.equal((await api('inbox', { action: 'status' })).checked, 0)
    }
    await check()
    const guide = require('../desktop/whats-new.cjs')[runtime.version]
    const label = require('../desktop/version-label.cjs')
    const current = 'PaperViz ' + label(runtime.version)
    assert.equal(
      await dialog.locator('.pv-inbox strong').textContent(),
      t('欢迎使用 ', 'Welcome to ') + current,
    )
    assert.deepEqual(await dialog.locator('.pv-inbox li').allTextContents(), guide.intro[lang])
    await shot(output + '/' + lang + '-inbox.png')
    await dialog.locator('.pv-inbox article.new').waitFor({ state: 'detached' })
    assert.equal(await dialog.getByText(/每天|daily/i).count(), 0)
    assert.equal(await dialog.locator('button').count(), 5)
    await click(t('删除通知', 'Delete notification'))
    await dialog.getByText(t('暂无消息', 'No messages')).waitFor()
    assert((await api('inbox', { action: 'status' })).removed.includes('intro:' + runtime.version))
    await click(t('撤销删除', 'Undo delete'))
    await dialog.locator('.pv-inbox strong').waitFor()
    await check()
    await p.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    assert(await envelope.evaluate((b) => document.activeElement === b))
    assert.equal(await p.locator('.pv-mail.unread').count(), 0)
    await click(t('设置', 'Settings'))
    await click(t('模型服务', 'AI providers'))
    const grid = p.locator('.pa-provider')
    const names = await grid.evaluateAll((items) =>
      items.map((el) => el.querySelector('span').firstChild.textContent),
    )
    assert.deepEqual(names, [
      'Codex',
      'Claude Code',
      'Antigravity',
      'DSH',
      'WorkBuddy',
      t('豆包工作版', 'Doubao Work'),
      'OpenCode',
      t('本地模型', 'Local model'),
      t('自备 API', 'API key'),
    ])
    assert(
      await grid.evaluateAll((items) => {
        const boxes = items.map((el) => el.getBoundingClientRect())
        return (
          boxes.every((b, i) => b.top === boxes[i - (i % 3)].top && b.left === boxes[i % 3].left) &&
          items.every((el) => el.scrollWidth <= el.clientWidth + 1)
        )
      }),
    )
    for (const [index, key] of [
      [4, 'workbuddy'],
      [5, 'doubao'],
      [6, 'opencode'],
    ]) {
      await click(names[index])
      await check()
      if (index === 5) {
        assert.equal(
          await dialog.locator('.pa-card').innerText(),
          t('正在开发中，即将上线。', 'In development. Coming soon.'),
        )
        assert.equal(await dialog.locator('.pa-card :is(button,input,select,img)').count(), 0)
        assert(!Object.hasOwn((await api('connect.status')).routes, 'doubao'))
      }
      if (index !== 6) await shot(output + '/' + lang + '-' + key + '.png')
    }
    await click('Antigravity')
    await p.getByText('Google Antigravity', { exact: false }).first().waitFor()
    await check()
    const installed = (await api('connect.status')).installed
    assert.equal(
      !!(await dialog.getByRole('button', { name: t('打开桌面版', 'Open Desktop'), exact: true }).count()),
      installed.agyDesktop,
    )
    await shot(output + '/' + lang + '-agents.png')
    await click('DSH')
    await check()
    await shot(output + '/' + lang + '-dsh.png')
    await p.keyboard.press('Escape')
    await envelope.click()
    // Replay the public catalog, with no DNS or HTTP connection.
    const format = require('../desktop/news-format.cjs')
    const source = require('../site/news.example.json')
    const day = 86400000
    const at = (n) => new Date(Date.now() + n * day).toISOString().slice(0, 19) + 'Z'
    const [major, minor] = runtime.version.split('.')
    const version = major + '.' + (Number(minor) + 1) + '.0'
    const sample = {
      ...require('../public/catalog.json'),
      version,
      downloads: format.packageNames(version).map((name) => ({
        name,
        hash: 'b'.repeat(64),
        url: format.releases + '/download/' + label.tag(version) + '/' + name,
      })),
      highlights: guide.update,
      news: {
        schema: 1,
        revision: 101,
        items: source.items.map((item) => ({ ...item, from: at(-1), until: at(2) })),
      },
    }
    await app.evaluate((_, value) => {
      globalThis.fetch = async () => Response.json(value)
    }, sample)
    await click(t('检查更新', 'Check for updates'))
    const release = dialog.locator('article').first()
    await release
      .getByText('PaperViz ' + label(version) + t(' 已发布', ' is available'), { exact: true })
      .waitFor()
    assert.deepEqual(await release.locator('li').allTextContents(), guide.update[lang])
    assert.deepEqual(await release.locator('.row button:visible').allTextContents(), [
      t('查看更新', 'View update'),
      t('稍后提醒', 'Remind me later'),
    ])
    for (const item of source.items) {
      const article = dialog.locator('article').filter({ hasText: item[lang].title })
      assert.equal(await article.locator('p').textContent(), item[lang].body)
    }
    assert(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth + 1))
    await shot(output + '/' + lang + '-inbox-preview.png')
    await click(t('稍后提醒', 'Remind me later'))
    assert((await api('inbox', { action: 'status' })).update.later)
    await click(t('恢复提醒', 'Restore alerts'))
    await release.getByText(t('更多选项', 'More options')).click()
    assert.equal(await release.locator('code:visible').count(), 2)
    await click(t('忽略此版', 'Ignore version'))
    assert((await api('inbox', { action: 'status' })).update.ignored)
    await click(t('恢复提醒', 'Restore alerts'))
    await app.evaluate(
      (_, value) => {
        globalThis.fetch = async () => Response.json(value)
      },
      { ...sample, news: { schema: 1, revision: 102, items: [] } },
    )
    await click(t('检查更新', 'Check for updates'))
    await dialog.getByText(source.items[0][lang].title).waitFor({ state: 'detached' })
    await dialog.getByRole('button', { name: t('打开用户指南', 'Open user guide'), exact: true }).click()
    await p.locator('.pageNav input').waitFor()
    await p.locator('.pageNav input').fill('5')
    await p.locator('.pageNav input').press('Enter')
    await p.locator('.page[data-page="5"][data-ready="true"]').waitFor()
    assert.deepEqual(errors, [])
    console.log(
      lang,
      runtime,
      'Inbox, release, welcome, notices, tips, snooze, ignore, focus, read, desktop detection, agents, guide p. 5 passed',
    )
  } catch (e) {
    console.error(errors)
    await shot(output + '/' + lang + '-failure.png')
    throw e
  } finally {
    await app.close()
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 3 })
  }
}
run('zh')
  .then(() => run('en'))
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
