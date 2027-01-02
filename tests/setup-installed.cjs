'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { spawnSync } = require('node:child_process')
const assert = require('node:assert/strict')
const { launch } = require('./nightly/fixture.cjs')
const version = require('../package.json').version
function setup(binary, home, lang, code = 0) {
  assert(binary && fs.existsSync(path.resolve(binary)))
  assert(fs.realpathSync(home).startsWith(fs.realpathSync('tmp') + path.sep))
  const nonce = randomUUID().replaceAll('-', '')
  const proc = spawnSync(path.resolve(binary), ['--setup-defaults=' + nonce], {
    timeout: 45000,
    env: { ...process.env, PV_HOME: home, PV_LANG: lang },
    windowsHide: true,
    encoding: 'utf8',
  })
  assert.equal(proc.status, code, proc.error?.message || proc.stderr)
  const receipt = path.join(home, 'default-setup.json')
  const data = fs.existsSync(receipt) ? JSON.parse(fs.readFileSync(receipt, 'utf8')) : null
  if (code !== 0) {
    assert.notEqual(data?.nonce, nonce)
    return
  }
  assert.equal(data.nonce, nonce)
  assert.equal(data.version, version)
  assert.equal(data.ok, true)
  return data
}
module.exports = { setup }

// Opt-in only. This uses the installed Codex account for discovery, never inference.
async function connectCodex({ p, click, api }, lang) {
  const t = (zh, en) => (lang === 'zh' ? zh : en)
  const field = (zh, en) => p.getByLabel(t(zh, en), { exact: true })
  await click(t('设置', 'Settings'))
  await click(t('模型服务', 'AI providers'))
  await click('Codex')
  await field('用途', 'Use for').selectOption('both')
  await click(t('允许本机直连', 'Allow connection'))
  await p
    .locator('.pa-result')
    .filter({ hasText: t('已读取模型列表', 'Model list received') })
    .waitFor({ timeout: 55000 })
  const model = field('模型', 'Model')
  const { items } = (await api('connect.status')).catalog
  const initial = await model.inputValue()
  // Cover the suggested model and an explicit selection when the account offers one.
  const alternate = lang === 'en' && items.find((row) => row.id !== initial)
  const id = alternate?.id || initial
  assert(id && items.some((row) => row.id === id))
  await model.selectOption({ value: id })
  await field('翻译模型', 'Translation model').selectOption({ value: '' })
  await click(t('应用选择', 'Apply'))
  await p
    .locator('.pa-result')
    .filter({ hasText: t('设置已保存', 'Preferences saved') })
    .waitFor()
  await p.keyboard.press('Escape')
  await p.locator('.pa-grid').waitFor({ state: 'hidden' })
  await click(t('设置', 'Settings'))
  await click(t('模型服务', 'AI providers'))
  const card = p.locator('.pa-provider').filter({ hasText: 'Codex' })
  await card.filter({ hasText: t('问答和翻译', 'Chat & translation') }).waitFor()
  assert.equal(await model.inputValue(), id)
  assert.equal(await field('翻译模型', 'Translation model').inputValue(), '')
  const saved = await api('connect.status')
  assert(saved.ready && saved.translationReady)
  assert.equal(saved.provider, 'codex')
  assert.equal(saved.translation, 'codex')
  assert.equal(saved.model, id)
  assert.equal(saved.translationModel, id)
  await p.keyboard.press('Escape')
  return id
}

async function verify(lang) {
  fs.mkdirSync('tmp', { recursive: true })
  const home = fs.realpathSync(fs.mkdtempSync(path.resolve('tmp/pv-install-')))
  const binary = process.env.PV_APP
  try {
    const first = setup(binary, home, lang)
    assert.equal(first.library, 'created')
    assert.equal(first.models.chat, null)
    assert.equal(first.models.translation, null)
    assert(first.message.includes(lang === 'zh' ? 'PaperViz 已安装完成' : 'PaperViz is installed'))
    assert.equal(setup(binary, home, lang).library, 'preserved')
    const session = await launch({ home, lang, skip: false })
    const { p, app, api, errors } = session
    let model
    try {
      await p.locator('.pv-mail').waitFor()
      assert.equal(await p.locator('[data-skip-setup]').count(), 0)
      await require('./first-welcome.cjs')(p)
      const init = await api('init')
      assert.equal(init.prefs.welcomePending, undefined)
      assert.equal(init.papers.length, 1)
      assert.equal(init.papers[0].metadata.guideLang, lang)
      assert.equal(init.prefs.introduced, true)
      assert.equal(await p.locator('html').getAttribute('data-theme'), 'system')
      if (process.argv.includes('--codex')) model = await connectCodex(session, lang)
      assert.deepEqual(errors, [])
    } finally {
      await app.close()
    }
    if (model) {
      const after = setup(binary, home, lang)
      assert.equal(after.library, 'preserved')
      for (const use of ['chat', 'translation']) {
        assert.equal(after.models[use]?.provider, 'Codex')
        assert.equal(after.models[use]?.model, model)
      }
      console.log(lang, 'Codex catalog, chat and translation saved and verified on restart')
    }
    fs.writeFileSync(path.join(home, 'location.json'), JSON.stringify(path.join(home, 'absent')))
    setup(binary, home, lang, 2)
    assert(!fs.existsSync(path.join(home, 'absent')))
    console.log(
      lang,
      version,
      'fresh, repeated, direct desk, guide, system theme, missing volume and stale receipt passed',
    )
  } finally {
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 })
  }
}
if (require.main === module)
  verify('zh')
    .then(() => verify('en'))
    .catch((e) => {
      console.error(e)
      process.exitCode = 1
    })
