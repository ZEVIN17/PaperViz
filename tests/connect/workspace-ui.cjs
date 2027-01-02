'use strict'
// Real Electron windows, fresh PV_HOME per case. The collection transport is
// substituted only in a disposable copy when exercising Zotero 10 dialogs.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { _electron } = require('playwright')
const root = path.resolve(__dirname, '../..')
const binary = process.env.PV_APP
const out = path.join(root, 'evidence/next/connections', binary ? 'installed' : '')
const scratch = fs.realpathSync(process.platform === 'darwin' ? '/tmp' : require('node:os').tmpdir())
fs.mkdirSync(out, { recursive: true })
fs.mkdirSync(scratch, { recursive: true })
const project = process.env.PV_CONNECTION_PROJECT || root
const baseline = process.argv.includes('--before')
const simulated = process.argv.includes('--fixture')
function fixtureProject(home) {
  // Inject the contract fixture into this disposable copy only.
  const dir = path.join(home, 'fixture-app')
  fs.mkdirSync(dir)
  fs.cpSync(path.join(project, 'desktop'), path.join(dir, 'desktop'), { recursive: true })
  for (const name of ['dist', 'sample', 'integrations', 'build', 'node_modules'])
    fs.symlinkSync(path.join(project, name), path.join(dir, name), 'junction')
  fs.copyFileSync(path.join(project, 'package.json'), path.join(dir, 'package.json'))
  const file = path.join(dir, 'desktop/main.cjs')
  const original = fs.readFileSync(file, 'utf8')
  const anchor = 'connection = create({'
  assert(original.includes(anchor))
  fs.writeFileSync(
    file,
    original.replace(
      anchor,
      anchor +
        ' zoteroRequest: require(' +
        JSON.stringify(require.resolve('./workspace-zotero.cjs')) +
        ').fixture().request,',
    ),
  )
  return dir
}
const results = []
async function run({ lang, width, height, known, fresh }) {
  const zh = lang === 'zh',
    t = (a, b) => (zh ? a : b)
  const home = fs.mkdtempSync(path.join(scratch, 'pv-setup-'))
  const entry = simulated ? fixtureProject(home) : project
  const vault = path.join(home, known ? 'Research papers' : 'PaperViz Library')
  const registry = path.join(home, 'appData', 'obsidian')
  const report = { lang, width, height, known, errors: [], screenshots: [] }
  results.push(report)
  if (known) {
    fs.mkdirSync(registry, { recursive: true })
    fs.mkdirSync(vault)
    const secondary = path.join(home, 'Current manuscript')
    fs.mkdirSync(secondary)
    fs.writeFileSync(
      path.join(registry, 'obsidian.json'),
      JSON.stringify({ vaults: { first: { path: vault, ts: 10 }, second: { path: secondary, ts: 9 } } }),
    )
  }
  let app, p
  const click = (title) => p.getByRole('button', { name: title, exact: true }).first().click()
  const api = (op, data) => p.evaluate(([op, data]) => window.pv.call(op, data || {}), [op, data])
  const photo = async (name) => {
    await p.waitForTimeout(380)
    const file =
      (simulated ? 'fixture-' : baseline ? 'before-' : '') + lang + '-' + width + '-' + name + '.png'
    await p.mouse.move(25, 120)
    await p.screenshot({ path: path.join(out, file), scale: 'css' })
    report.screenshots.push(file)
    const dimensions = await p.evaluate(() =>
      [
        ...document.querySelectorAll(
          '.ll-connect,.ll-block,.ll-actions,.pv-welcome,.config,.ll-title,.setup-flow',
        ),
      ]
        .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 2)
        .map((el) => el.className),
    )
    assert.deepEqual(dimensions, [])
  }
  const launch = async () => {
    const env = { ...process.env, PV_HOME: home, PV_LANG: lang }
    delete env.ELECTRON_RUN_AS_NODE
    assert(!binary || !simulated)
    app = await _electron.launch({
      ...(binary ? { args: [], executablePath: binary } : { args: [entry] }),
      env,
    })
    if (binary) await require('../app-identity.cjs')(app, report)
    p = await app.firstWindow()
    p.setDefaultTimeout(8000)
    p.on('pageerror', (e) => report.errors.push(e.message))
    await p.locator('.app').waitFor()
    await app.evaluate(
      ({ BrowserWindow }, { width, height }) => {
        const w = BrowserWindow.getAllWindows()[0]
        w.setMinimumSize(320, 420)
        w.setContentSize(width, height)
      },
      { width, height },
    )
    await p.emulateMedia({
      colorScheme: zh ? 'light' : 'dark',
      reducedMotion: zh ? 'no-preference' : 'reduce',
    })
  }
  try {
    await launch()
    await click(t('开始设置', 'Get started'))
    await click(t('继续', 'Continue'))
    await click(t('暂时跳过', 'Skip for now'))
    const confirm = p.getByRole('button', { name: t('确认连接', 'Connect') })
    if (!baseline) await confirm.waitFor()
    await photo('setup')
    assert(!fs.existsSync(path.join(vault, 'PaperViz')))
    if (baseline) return
    if (known) {
      await p.locator('.ll-custom summary').click()
      await p.getByRole('combobox', { name: t('新笔记位置', 'New note location') }).selectOption('topic')
      await photo('custom')
      await click(t('预览整理范围', 'Preview library'))
      await p.locator('.mirror-preview').waitFor()
      await p
        .getByRole('dialog')
        .getByRole('button', { name: t('关闭', 'Close') })
        .click()
      assert(!fs.existsSync(path.join(vault, 'PaperViz')))
      await p.locator('.ll-custom summary').click()
    }
    if (!fresh) {
      await click(t('暂时跳过', 'Skip for now'))
      assert(!fs.existsSync(path.join(vault, 'PaperViz')))
      await click(t('上一步', 'Back'))
    }
    await confirm.click()
    await p
      .locator('.ll-status')
      .filter({ hasText: t('配置已验证', 'Setup verified') })
      .waitFor()
    const state = await api('connect.status')
    assert.equal(state.workspaceLayout, known ? 'topic' : 'flat')
    assert.equal(state.vault, vault)
    await photo('verified')
    await click(t('继续', 'Continue'))
    await click(t('进入书桌', 'Open my desk'))
    await require('../first-welcome.cjs')(p)
    await p.locator('.pv-welcome').waitFor({ state: 'hidden' })
    const sample = path.join(root, 'sample/The-Reading-Gap.pdf')
    await p.locator('input[accept=".pdf"][multiple]').first().setInputFiles(sample)
    await p.locator('.page[data-ready=true]').first().waitFor()
    let sync = await api('connect.mirrorSync')
    // Page indexing may change while the initial note is being rendered.
    for (
      let retry = 0;
      retry < 12 && !sync.error && sync.items.some((i) => i.state === 'pending');
      retry++
    ) {
      await p.waitForTimeout(120)
      sync = await api('connect.mirrorSync')
    }
    assert.equal(sync.error, '')
    const item = sync.items.find((item) => item.state === 'synced')
    assert(item, JSON.stringify(sync))
    report.file = path.basename(item.note)
    const file = path.join(vault, item.note)
    assert(fs.readFileSync(file, 'utf8').includes('paperviz://open/'))
    await click(t('设置', 'Settings'))
    await p.locator('.settings nav').getByRole('button', { name: 'Obsidian', exact: true }).click()
    await p.locator('.pv-mirror-row').first().waitFor()
    await photo('settings')
    if (simulated) {
      assert.equal(state.collection.name, 'PaperViz')
      await p.locator('.settings nav').getByRole('button', { name: 'Zotero', exact: true }).click()
      await p.locator('.ll-collection summary').click()
      const picker = p.getByRole('combobox', { name: t('添加本机论文', 'Add a local paper') })
      await picker.selectOption({ index: 1 })
      await photo('zotero-citation')
      await click(t('确认添加题录', 'Add citation'))
      await p
        .locator('.ll-paper [role=status]')
        .filter({ hasText: t('题录已关联', 'Citation linked') })
        .waitFor()
      const library = await api('list', { q: '' })
      const linked = library.papers.find((row) => row.metadata.zoteroCitation)
      assert.equal(linked.metadata.zoteroCitation.key, 'DOCTEST2')
      const row = (await api('connect.mirrorSync')).items.find((row) => row.paper === linked.id)
      assert(
        fs
          .readFileSync(path.join(vault, row.note), 'utf8')
          .includes('zotero://select/library/items/DOCTEST2'),
      )
      await photo('zotero-linked')
      report.simulatedZotero = true
    }
    await app.close()
    app = null
    await launch()
    assert.equal((await api('connect.status')).workspaceLayout, state.workspaceLayout)
    fs.appendFileSync(file, '\nA private addition.\n')
    await api('patch', { id: item.paper, patch: { metadata: { page: 2 } } })
    await api('connect.mirrorSync')
    const expected = fs.readFileSync(file, 'utf8')
    assert(expected.includes('?page=2)'))
    assert(expected.endsWith('A private addition.\n'))
    await api('connect.disconnect', { provider: 'vault' })
    await api('patch', { id: item.paper, patch: { metadata: { page: 3 } } })
    await api('connect.mirrorSync')
    assert.equal(fs.readFileSync(file, 'utf8'), expected)
    assert.deepEqual(report.errors, [])
    report.readingLink = true
    report.disconnect = true
  } catch (e) {
    console.error(
      await p
        ?.locator('body')
        .innerText()
        .catch(() => ''),
      report.errors,
    )
    throw e
  } finally {
    if (app) await app.close()
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 3 })
  }
}
;(async () => {
  await run({ lang: 'zh', width: 1370, height: 850, known: true, fresh: true })
  if (!simulated) await run({ lang: 'en', width: 860, height: 640, known: false })
  fs.writeFileSync(
    path.join(out, simulated ? 'fixture-ui.json' : baseline ? 'before.json' : 'ui.json'),
    JSON.stringify(results, null, 2) + '\n',
  )
  console.log(results)
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
