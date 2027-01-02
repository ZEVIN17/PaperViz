'use strict'
// Source UI plus a disposable loopback Messages service. No installed
// providers, user library or real API key are used.
const { launch } = require('../nightly/fixture.cjs')
const { openPractice } = require('../practice.cjs')
const assert = require('node:assert/strict')
const { rmSync } = require('node:fs')
const { createServer } = require('node:http')

async function trial(lang) {
  const zh = lang === 'zh'
  const t = (cn, en) => (zh ? cn : en)
  const sent = []
  const models = ['daily', 'detail', 'translate'].map((id) => ({
    id,
    display_name: id,
    capabilities: { effort: { low: { supported: true }, high: { supported: true } } },
  }))
  const server = createServer(async (request, response) => {
    if (!request.headers['anthropic-version']) return response.writeHead(400).end()
    response.setHeader('Content-Type', 'application/json')
    if (request.url === '/v1/models') return response.end(JSON.stringify({ data: models }))
    if (request.url !== '/v1/messages') return response.writeHead(404).end()
    let body = ''
    for await (const chunk of request) body += chunk
    sent.push(JSON.parse(body))
    response.end(
      JSON.stringify({ content: [{ type: 'text', text: 'Evidence [p. 1]' }], stop_reason: 'end_turn' }),
    )
  })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  const { p, app, api, home, click, ready, tool, errors, shot } = await launch({
    lang,
    skip: false,
    width: zh ? 735 : 1180,
    height: zh ? 610 : 800,
  })
  const field = (name) => p.getByLabel(name, { exact: true })
  const protocol = field(t('接口格式', 'Protocol'))
  const apply = async () => {
    await click(t('应用选择', 'Apply'))
    await p
      .locator('.pa-result')
      .filter({ hasText: t('设置已保存', 'Preferences saved') })
      .waitFor()
    return api('connect.status')
  }
  async function check(name) {
    const overflow = await p.evaluate(() =>
      [
        ...document.querySelectorAll(
          '.pa-stage,.pa-card,.pa-shortcut,.pa-model-pop,.pa-plan,.pa-selectors,.config',
        ),
      ]
        .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 2)
        .map((el) => el.className),
    )
    assert.deepEqual(overflow, [])
    if (process.argv.includes('--screens')) await shot('tmp/nightly/models-' + name + '-' + lang + '.png')
  }
  try {
    await p.emulateMedia({ colorScheme: zh ? 'dark' : 'light', reducedMotion: 'reduce' })
    await click(t('开始设置', 'Get started'))
    await click(t('继续', 'Continue'))
    await click(t('自备 API', 'API key'))
    const key = p.locator('.pa-card input[type=password]')
    await key.fill('temporary-test-only')
    await protocol.selectOption('anthropic')
    assert.equal(await key.inputValue(), '')
    const base = field(t('地址', 'Base URL'))
    assert.equal(await base.inputValue(), 'https://api.anthropic.com/v1')
    await click(t('本地模型', 'Local model'))
    await protocol.selectOption('anthropic')
    await base.fill('http://127.0.0.1:' + server.address().port + '/v1')
    await click(t('读取模型列表', 'Find models'))
    await field(t('推理强度', 'Reasoning')).selectOption('low')
    await click(t('添加常用问答模型', 'Add chat shortcut'))
    await field(t('常用推理强度 1', 'Shortcut reasoning 1')).selectOption('high')
    await field(t('翻译模型', 'Translation model')).selectOption('translate')
    await field(t('翻译推理强度', 'Translation reasoning')).selectOption('low')
    const config = await apply()
    assert.equal(config.model, 'daily')
    assert.deepEqual(config.routes.local.presets, [{ model: 'detail', effort: 'high' }])
    assert.equal(config.translationModel, 'translate')
    assert.equal(config.translationEffort, 'low')
    assert.equal(config.local.protocol, 'anthropic')
    await check('first')
    await click(t('继续', 'Continue'))
    await click(t('暂时跳过', 'Skip for now'))
    await click(t('进入书桌', 'Open my desk'))
    await require('../first-welcome.cjs')(p)
    await openPractice(p)
    await ready()
    await tool('chat')
    const composer = p.locator('.composer textarea')
    await composer.fill('Draft with evidence')
    const choose = () => click(t('选择模型', 'Choose model'))
    await choose()
    await check('shortcuts')
    const shortcut = (model) => p.locator('.pa-shortcut').filter({ hasText: model })
    await shortcut('detail').click()
    assert.equal(await composer.inputValue(), 'Draft with evidence')
    assert.equal(sent.length, 0)
    await composer.press('Enter')
    await p.locator('.chat .cite').first().waitFor()
    assert.equal(sent[0].model, 'detail')
    assert.equal(sent[0].output_config.effort, 'high')
    await choose()
    await shortcut('daily').click()
    await composer.fill('Another question')
    await composer.press('Enter')
    await p.locator('.chat .cite').nth(1).waitFor()
    assert.equal(sent[1].model, 'daily')
    assert.equal(sent[1].messages.length, 1)
    assert.equal(sent[1].output_config.effort, 'low')
    await api('connect.translate', { id: 'test-translate', text: 'evidence' })
    assert.equal(sent[2].model, 'translate')
    await choose()
    await click(t('更换服务', 'Switch provider'))
    await field(t('用途', 'Use for')).selectOption('translate')
    await click(t('读取模型列表', 'Find models'))
    await p
      .locator('.pa-result')
      .filter({ hasText: t('已读取模型列表', 'Model list received') })
      .waitFor()
    await field(t('翻译推理强度', 'Translation reasoning')).selectOption('high')
    const after = await apply()
    assert.equal(after.model, 'daily')
    assert.equal(after.effort, 'low')
    assert.deepEqual(after.routes.local.presets, config.routes.local.presets)
    assert.equal(after.translationEffort, 'high')
    await field(t('用途', 'Use for')).selectOption('both')
    await check('settings')
    await click(t('移除常用模型 1', 'Remove shortcut 1'))
    assert.deepEqual((await apply()).routes.local.presets, [])
    const use = field(t('用途', 'Use for'))
    await use.selectOption('ask')
    await protocol.selectOption('openai')
    await p.getByText(/翻译将暂停|pauses translation/).waitFor()
    await field(t('模型名称', 'Model ID')).fill('daily')
    const chatOnly = await apply()
    assert.equal(chatOnly.ready, true)
    assert.equal(chatOnly.translationReady, false)
    await use.selectOption('translate')
    await protocol.selectOption('anthropic')
    await p.getByText(/问答将暂停|pauses chat/).waitFor()
    await field(t('翻译模型', 'Translation model')).fill('translate')
    const trOnly = await apply()
    assert.equal(trOnly.ready, false)
    assert.equal(trOnly.translationReady, true)
    assert.equal(trOnly.translationModel, 'translate')
    assert.equal(sent.length, 3)
    assert.deepEqual(errors, [])
    console.log(
      lang,
      'onboarding, Messages protocol, per-chat switching, isolated history and independent translation passed',
    )
  } finally {
    server.closeAllConnections()
    server.close()
    await app.close()
    rmSync(home, { recursive: true, force: true })
  }
}
;(async () => {
  for (const lang of ['en', 'zh']) await trial(lang)
})().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
