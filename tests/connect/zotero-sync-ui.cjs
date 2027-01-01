'use strict'
const { _electron } = require('playwright')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const assert = require('node:assert/strict')
const root = path.resolve(__dirname, '../..')
async function run(lang, width) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pv-sync-ui-')))
  const dir = path.join(home, 'app')
  const t = (zh, en) => (lang === 'zh' ? zh : en)
  const out = path.join(root, 'tmp', 'sync-ui')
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
    const z=require(${JSON.stringify(require.resolve('./sync-zotero-fixture.cjs'))}).fixture(home)
    electron.dialog.showOpenDialog=async()=>({filePaths:[z.dir]})
    connection = create({zoteroRequest:z.request,`,
    ),
  )
  const env = { ...process.env, PV_HOME: home, PV_LANG: lang }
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
    await click(t('确认并自动配置', 'Confirm automatic setup'))
    await page
      .locator('.ll-status')
      .filter({ hasText: t('配置已验证', 'Setup verified') })
      .waitFor()
    await click(t('继续', 'Continue'))
    await click(t('进入书桌', 'Open my desk'))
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
    await page.locator('.zs summary').click()
    await click(t('选择 storage 并预览', 'Choose storage and preview'))
    await page.locator('.zs-counts').waitFor()
    const panel = page.locator('.zs')
    assert.equal(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), true)
    await page.screenshot({ path: path.join(out, lang + '-preview.png') })
    await click(t('授权并开启同步', 'Authorize and sync'))
    await page
      .locator('.zs summary')
      .filter({ hasText: t('已启用双向同步', 'Two-way sync on') })
      .waitFor()
    const s = await api('connect.zoteroSync', { action: 'status' })
    assert.equal(s.stats.new, 1, JSON.stringify(s))
    const papers = (await api('list', {})).papers
    assert(papers.some((row) => row.metadata.zotero?.doi === '10.1234/demo'))
    await click(t('暂停', 'Pause'))
    await click(t('恢复同步', 'Resume'))
    await page
      .locator('.zs summary')
      .filter({ hasText: t('已启用双向同步', 'Two-way sync on') })
      .waitFor()
    await click(t('关闭并清除授权', 'Stop and forget key'))
    await page
      .locator('.zs summary')
      .filter({ hasText: t('双向同步论文和 PDF', 'Sync papers and PDFs both ways') })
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
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
