'use strict'
const { _electron } = require('playwright')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const assert = require('node:assert/strict')
const root = path.resolve(__dirname, '../..')
async function run(lang, width, scenario = 'manual') {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pv-sync-ui-')))
  const dir = path.join(home, 'app')
  const t = (zh, en) => (lang === 'zh' ? zh : en)
  const out = path.join(root, 'tmp', 'sync-ui', scenario === 'manual' ? '' : scenario)
  fs.mkdirSync(out, { recursive: true })
  fs.mkdirSync(dir)
  fs.cpSync(path.join(root, 'desktop'), path.join(dir, 'desktop'), { recursive: true })
  for (const name of ['dist', 'sample', 'integrations', 'build', 'node_modules'])
    fs.symlinkSync(path.join(root, name), path.join(dir, name), 'junction')
  fs.copyFileSync(path.join(root, 'package.json'), path.join(dir, 'package.json'))
  const main = path.join(dir, 'desktop/main.cjs')
  fs.writeFileSync(
    main,
    fs.readFileSync(main, 'utf8').replace(
      'connection = create({',
      `
    const z=require(${JSON.stringify(require.resolve('./sync-zotero-fixture.cjs'))}).fixture(process.env.PV_AUTOMATIC?require('node:path').join(home,'Zotero'):home)
    if(process.env.PV_AUTOMATIC)require('node:fs').writeFileSync(require('node:path').join(home,'Zotero','zotero.sqlite'),'fixture')
    const parent=z.put({itemType:'journalArticle',collections:[z.collection.key],title:'The Reading Gap',creators:[{creatorType:'author',name:'Research Group'}]})
    z.put({itemType:'attachment',parentItem:parent.key,linkMode:'imported_file',contentType:'application/pdf',filename:'article.pdf',title:'PDF'},require('node:fs').readFileSync(require('node:path').join(__dirname,'../sample/The-Reading-Gap.pdf')))
    electron.dialog.showOpenDialog=async()=>({filePaths:[z.dir]})
    connection = create({zoteroRequest:z.request,`,
    ),
  )
  const env = { ...process.env, PV_HOME: home, PV_LANG: lang }
  if (scenario !== 'manual') env.PV_AUTOMATIC = '1'
  delete env.ELECTRON_RUN_AS_NODE
  const app = await _electron.launch({ args: [dir], env })
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(7000)
  const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
  const api = (op, data) => page.evaluate(([op, d]) => window.pv.call(op, d), [op, data])
  try {
    await page.locator('.app').waitFor()
    await app.evaluate(
      ({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0].setContentSize(width, 740),
      width,
    )
    await page.emulateMedia({ colorScheme: t('light', 'dark'), reducedMotion: 'reduce' })
    await click(t('开始设置', 'Get started'))
    await click(t('继续', 'Continue'))
    await click(t('暂时跳过', 'Skip for now'))
    await page.locator('.ll-actions .primary').waitFor()
    await page.screenshot({
      path: path.join(out, lang + '-connections.png'),
      scale: 'css',
      maskColor: '#a59c92',
      mask: [page.locator('.ll-destination[open] .ll-path')],
    })
    if (scenario === 'import')
      await page.getByRole('combobox', { name: t('连接方式', 'Access') }).selectOption('import')
    await click(t('确认连接', 'Connect'))
    await page
      .locator('.ll-status')
      .filter({ hasText: t('配置已验证', 'Setup verified') })
      .waitFor()
    const first = page.locator('.ll-setup .zs')
    await first.locator('summary').first().waitFor()
    assert.equal((await api('connect.zoteroSync', { action: 'status' })).enabled, false)
    await page.screenshot({
      path: path.join(out, lang + '-link.png'),
      scale: 'css',
      maskColor: '#a59c92',
      mask: [page.locator('.ll-destination[open] .ll-path')],
    })
    if (scenario !== 'manual') {
      if (scenario === 'import') {
        assert.equal(await first.evaluate((el) => el.open), false)
        await click(t('继续', 'Continue'))
      } else {
        const keep = t('仅连接', 'Keep link only')
        await first.getByRole('button', { name: t('授权并同步', 'Authorize and sync') }).waitFor()
        const plan = await api('connect.zoteroSync', { action: 'status' })
        assert.equal(plan.enabled, false)
        assert.equal(plan.stats.pull, 1)
        assert.equal(plan.directory, path.join(home, 'Zotero', 'storage'))
        await click(keep)
      }
      await click(t('进入书桌', 'Open my desk'))
      await require('../first-welcome.cjs')(page)
      const stopped = await api('connect.zoteroSync', { action: 'status' })
      assert.equal(stopped.phase, 'off')
      assert(!stopped.ticket && !stopped.enabled)
      assert(!(await api('list', {})).papers.some((p) => p.metadata?.zotero))
      assert.deepEqual(errors, [])
      console.log(lang, width, scenario, 'no copies before approval, passed')
      return
    }
    await first
      .getByRole('button', { name: t('选择附件目录并预览', 'Choose PDF folder and preview') })
      .click()
    await first.locator('.zs-counts').waitFor({ state: 'attached' })
    assert.equal((await api('connect.zoteroSync', { action: 'status' })).enabled, false)
    const approve = first.getByRole('button', { name: t('授权并同步', 'Authorize and sync') })
    await approve.scrollIntoViewIfNeeded()
    assert(await first.evaluate((el) => el.clientWidth + 1 >= el.scrollWidth))
    await page.screenshot({
      path: path.join(out, lang + '-wizard.png'),
      scale: 'css',
      maskColor: '#a59c92',
      mask: [page.locator('.zs-directory:visible,.ll-path:visible')],
    })
    await approve.click()
    const grant = await api('connect.zoteroSync', { action: 'status' })
    assert.equal(grant.mode, 'manage')
    assert.equal(grant.stats.pull, 1)
    assert.equal(grant.range, 'collection')
    assert.equal(grant.shareNotes, false)
    assert.equal(grant.deletions, true)
    await first
      .locator('summary')
      .filter({ hasText: t('已同步', 'Synced') })
      .waitFor()
    await first.getByRole('button', { name: t('关闭并清除本机授权', 'Stop and forget key') }).click()
    await first
      .locator('summary')
      .filter({ hasText: t('仅连接', 'Connected only') })
      .waitFor()
    await click(t('继续', 'Continue'))
    await click(t('进入书桌', 'Open my desk'))
    await require('../first-welcome.cjs')(page)
    await page.locator('.pv-welcome').waitFor({ state: 'hidden' })
    const doc = await require('pdf-lib').PDFDocument.load(
      fs.readFileSync(path.join(root, 'sample/The-Reading-Gap.pdf')),
    )
    doc.setTitle('A reproducible study')
    doc.setAuthor('Example Author')
    await page
      .locator('input[accept=".pdf"][multiple]')
      .first()
      .setInputFiles({
        name: 'test.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from(await doc.save()),
      })
    await page.locator('.page[data-ready=true]').first().waitFor()
    await click(t('返回书桌', 'Back to desk'))
    await page
      .locator('.book')
      .filter({ has: page.locator('.cover:not(.handbook)') })
      .first()
      .getByRole('button', { name: t('管理论文', 'Manage paper') })
      .click()
    await page.locator('.zs-fields summary').click()
    await page.getByRole('textbox', { name: 'DOI', exact: true }).fill('10.1234/demo')
    await page.getByRole('combobox', { name: t('文献类型', 'Item type') }).selectOption('journalArticle')
    await click(t('保存', 'Save'))
    await click('Zotero')
    await page.locator('.zs > summary').click()
    await page.getByRole('combobox', { name: t('同步范围', 'Scope') }).selectOption('all')
    await click(t('选择附件目录并预览', 'Choose PDF folder and preview'))
    await page.locator('.zs-counts').waitFor()
    const panel = page.locator('.zs')
    assert.equal(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), true)
    await panel
      .getByRole('button', { name: t('授权并同步', 'Authorize and sync') })
      .scrollIntoViewIfNeeded()
    await page.screenshot({
      path: path.join(out, lang + '-preview.png'),
      scale: 'css',
      maskColor: '#a59c92',
      mask: [page.locator('.zs-directory:visible')],
    })
    await click(t('授权并同步', 'Authorize and sync'))
    await page
      .locator('.zs > summary')
      .filter({ hasText: t('已同步', 'Synced') })
      .waitFor()
    const s = await api('connect.zoteroSync', { action: 'status' })
    assert.equal(s.stats.new, 1, JSON.stringify(s))
    const papers = (await api('list', {})).papers
    assert(papers.some((row) => row.metadata.zotero?.doi === '10.1234/demo'))
    await click(t('暂停', 'Pause'))
    await page.locator('.pv-mail.unread').waitFor({ state: 'attached' })
    await page.keyboard.press('Escape')
    await page.locator('.pv-mail').click()
    const paused = page
      .locator('.pv-inbox article')
      .filter({ hasText: t('Zotero 同步已暂停', 'Zotero sync is paused') })
    await paused.waitFor()
    assert.equal(
      await paused.locator('p').textContent(),
      t('请打开 Zotero，继续同步文献。', 'Open Zotero to keep your papers in sync.'),
    )
    assert.equal((await api('connect.zoteroSync', { action: 'status' })).phase, 'paused')
    await page.screenshot({ path: path.join(out, lang + '-local.png'), scale: 'css' })
    await paused.getByRole('button', { name: t('恢复同步', 'Resume sync'), exact: true }).click()
    await paused.waitFor({ state: 'detached' })
    await page.keyboard.press('Escape')
    await click('Zotero')
    await page.locator('.zs > summary').click()
    await page
      .locator('.zs > summary')
      .filter({ hasText: t('已同步', 'Synced') })
      .waitFor()
    const resumed = await api('connect.zoteroSync', { action: 'status' })
    for (const field of ['enabled', 'mode', 'range', 'folders', 'shareNotes', 'deletions', 'directory'])
      assert.equal(resumed[field], s[field], field)
    await click(t('暂停', 'Pause'))
    await click(t('恢复同步', 'Resume'))
    await page
      .locator('.zs > summary')
      .filter({ hasText: t('已同步', 'Synced') })
      .waitFor()
    await click(t('关闭并清除本机授权', 'Stop and forget key'))
    await page
      .locator('.zs > summary')
      .filter({ hasText: t('仅连接', 'Connected only') })
      .waitFor()
    assert.deepEqual(errors, [])
    console.log(lang, width, 'passed')
  } catch (e) {
    console.error(errors, await page.locator('body').innerText())
    await page.screenshot({ path: path.join(out, lang + '-error.png') })
    throw e
  } finally {
    await app.close()
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 3 })
  }
}
run('zh', 1060)
  .then(() => run('en', 730))
  .then(() => run('zh', 800, 'automatic'))
  .then(() => run('en', 800, 'import'))
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
