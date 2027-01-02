'use strict'
// Exercise the desktop interactively, with an ephemeral loopback model server.
// No network to a real provider is needed. --chatgpt additionally verifies Codex model menus only.
const { openPractice } = require('../practice.cjs')
if (!process.argv.includes('--keep-setup')) process.argv.push('--keep-setup')
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const assert = require('node:assert/strict')
const { withReader, installed, artifact } = require('./dev.cjs')
const output = path.resolve(__dirname, '../../tmp/agent-ui')
fs.mkdirSync(output,{recursive:true})
const report = {
  recordedAt: new Date().toISOString(),
  build: installed ? 'macOS DMG' : 'development',
  runs: [],
}
const chatgpt = process.argv.includes('--chatgpt')
const ids = ['pv-fixture-text', 'pv-fixture-vision']
async function test(lang) {
  const t = (a, b) => (lang === 'zh' ? a : b)
  const received = []
  const service = http.createServer(async (req, res) => {
    if (req.url === '/v1/models') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          data: [
            { id: ids[0], input_modalities: ['text'] },
            {
              id: ids[1],
              input_modalities: ['text', 'image'],
              supported_reasoning_efforts: ['basic', 'detailed'],
            },
          ],
        }),
      )
      return
    }
    if (req.url !== '/v1/chat/completions') return res.writeHead(404).end()
    let body = ''
    for await (const chunk of req) body += chunk
    const request = JSON.parse(body)
    received.push(request)
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    res.write('data: {"choices":[{"delta":{"content":"Evidence "}}]}\n\n')
    if (JSON.stringify(request.messages.at(-1)).includes('please wait')) return
    setTimeout(
      () =>
        res.end(
          'data: {"choices":[{"delta":{"content":"[p. 1]"},"finish_reason":"stop"}],"usage":{"prompt_tokens":19,"completion_tokens":6,"total_tokens":25}}\n\ndata: [DONE]\n\n',
        ),
      110,
    )
  })
  await new Promise((r) => service.listen(0, '127.0.0.1', r))
  const run = { lang, steps: [], screens: [] }
  report.runs.push(run)
  try {
    await withReader(
      async ({ p, app, api, click, dmg }) => {
        if (report.dmg) assert.equal(report.dmg, dmg)
        report.dmg = dmg
        const errors = []
        p.on('pageerror', (error) => errors.push(error.message))
        const dark = lang === 'zh'
        await app.evaluate(({ BrowserWindow }, dark) => {
          const win = BrowserWindow.getAllWindows()[0]
          win.setContentSize(...(dark ? [1040, 780] : [1350, 855]))
          win.webContents.setZoomFactor(dark ? 1.25 : 1)
        }, dark)
        await p.emulateMedia({ colorScheme: dark ? 'dark' : 'light' })
        p.setDefaultTimeout(16000)
        const button = (name) => p.getByRole('button', { name, exact: true }).first()
        async function capture(name) {
          await p.waitForTimeout(360)
          const dimensions = await p.evaluate(() => {
            const nodes = [
              ...document.querySelectorAll(
                '.pa-grid,.pa-card,.pa-stage,.pa-model-pop,.pa-disclosure,.composer',
              ),
            ].filter((node) => node.getBoundingClientRect().width)
            const overflow = nodes
              .filter((node) => node.scrollWidth > node.clientWidth + 2)
              .map((node) => node.className)
            return { overflow, width: innerWidth, height: innerHeight }
          })
          run.screens.push({ name, ...dimensions })
          const file = path.join(output, artifact('agent-' + lang + '-' + name + '.jpg'))
          const b64 = await app.evaluate(async ({ BrowserWindow }) =>
            (await BrowserWindow.getAllWindows()[0].webContents.capturePage())
              .resize({ width: 1120 })
              .toJPEG(85)
              .toString('base64'),
          )
          fs.writeFileSync(file, Buffer.from(b64, 'base64'))
          assert.deepEqual(dimensions.overflow, [], 'Unexpected horizontal overflow at ' + name)
        }
        const fresh = await api('connect.status')
        assert(!fresh.ready)
        await click(t('开始设置', 'Get started'))
        await click(t('继续', 'Continue'))
        await p.locator('.pa-grid').waitFor()
        assert.equal(await p.locator('.pa-provider').count(), 9)
        await capture('setup')
        run.steps.push('fresh onboarding and discovery')
        if (chatgpt && lang === 'en') {
          await click('Codex')
          await click('Allow connection')
          await p
            .locator('.pa-result')
            .filter({ hasText: 'Model list received' })
            .waitFor({ timeout: 55000 })
          const config = await api('connect.status')
          assert.equal(config.catalog.identity, 'chatgpt')
          assert.equal(
            config.catalog.items.length,
            await p.getByLabel('Model', { exact: true }).locator('option').count(),
          )
          const row = config.catalog.items.find((item) => item.effort.length)
          assert(row)
          await p.getByLabel('Model', { exact: true }).selectOption({ value: row.id })
          await p.getByLabel('Reasoning', { exact: true }).selectOption({ value: row.effort[0] })
          await click('Apply')
          await p.locator('.pa-result').filter({ hasText: 'Preferences saved' }).waitFor()
          assert.equal((await api('connect.status')).effort, row.effort[0])
          run.codex = {
            visible: config.catalog.items.length,
            reasoningLevels: row.effort.length,
            limitWindows: config.catalog.limits.length,
          }
          await click('Disconnect')
          await p.locator('.pa-result').filter({ hasText: 'Disconnected' }).waitFor()
          assert(!(await api('connect.status')).linked)
          run.steps.push('live Codex catalog, model, reasoning and revocation without inference')
        }
        await click(t('自备 API', 'API key'))
        await p.locator('.pa-card input[type="password"]').fill('temporary-test-only')
        const base = p.getByLabel(t('地址', 'Base URL'), { exact: true })
        await base.fill('https://example.com/v1')
        assert.equal(await p.locator('.pa-card input[type="password"]').inputValue(), '')
        await click(t('本地模型', 'Local model'))
        await base.fill('https://example.com/v1')
        await click(t('读取模型列表', 'Find models'))
        await p.locator('.pa-warning').waitFor()
        assert.equal(received.length, 0)
        await base.fill('http://127.0.0.1:' + service.address().port + '/v1')
        await click(t('读取模型列表', 'Find models'))
        const model = p.getByLabel(t('模型', 'Model'), { exact: true })
        await model.waitFor()
        assert.equal(await model.locator('option').count(), 2)
        await click(t('应用选择', 'Apply'))
        await p
          .locator('.pa-result')
          .filter({ hasText: t('设置已保存', 'Preferences saved') })
          .waitFor()
        assert.equal((await api('connect.status')).model, ids[0])
        await capture('local')
        run.steps.push(
          'draft secret cleared on URL change, non-loopback refused, local model discovery and save',
        )
        await click(t('继续', 'Continue'))
        await click(t('暂时跳过', 'Skip for now'))
        await click(t('进入书桌', 'Open my desk'))
        await require('../first-welcome.cjs')(p)
        await p.locator('.pv-welcome').waitFor({ state: 'hidden' })
        await openPractice(p)
        await p.locator('.page[data-ready=true][data-page="1"]').waitFor()
        const tool = (id) =>
          p
            .locator('[data-tool="' + id + '"]')
            .first()
            .click()
        await tool('vision')
        await click(t('问图表', 'Ask about figure'))
        const message = p.locator('.composer textarea')
        await message.waitFor()
        await p.waitForFunction(() => document.querySelector('.composer textarea').value.length > 0)
        assert.match(await message.inputValue(), /原图|selected region/)
        assert.equal(received.length, 0)
        await message.fill('my draft')
        await tool('vision')
        await click(t('问图表', 'Ask about figure'))
        assert.equal(await message.inputValue(), 'my draft')
        await message.press('Enter')
        await p
          .getByText(t('当前模型不支持图像，请更换模型', 'Choose a model with image support.'), {
            exact: true,
          })
          .waitFor()
        assert.equal(received.length, 0)
        run.steps.push('figure suggestion without sending, preserve edits, block a text-only model')
        const choose = () => click(t('选择模型', 'Choose model'))
        await choose()
        await model.selectOption(ids[1])
        const effort = p.getByLabel(t('推理强度', 'Reasoning'), { exact: true })
        await effort.waitFor()
        await p.locator('.pa-model-pop .primary:not(:disabled)').waitFor()
        await effort.selectOption('detailed')
        await capture('models')
        await p.locator('.pa-model-pop .primary').click()
        await p.locator('.pa-model-pop').waitFor({ state: 'hidden' })
        await message.press('Enter')
        await p.locator('.chat .cite').first().waitFor()
        const sent = received[0]
        assert.equal(sent.model, ids[1])
        assert.equal(sent.reasoning_effort, 'detailed')
        assert(
          sent.messages
            .at(-1)
            .content.some((x) => x.type === 'image_url' && /^data:image/.test(x.image_url.url)),
        )
        assert(sent.messages.at(-1).content[0].text.includes('my draft'))
        await capture('answer')
        run.steps.push('switch model and effort, send selected figure and evidence, stream a cited answer')
        await message.fill('please wait')
        await message.press('Enter')
        await p.locator('.turn.assistant').nth(1).getByText('Evidence', { exact: true }).waitFor()
        await click(t('停止', 'Stop'))
        await p.locator('.chat [role="alert"]').waitFor()
        assert(received[1].messages.length >= 4)
        await message.fill('continue after stop')
        await message.press('Enter')
        await p.locator('.chat .cite').nth(1).waitFor()
        assert.equal(received.length, 3)
        run.steps.push('follow-up with same model, stop, continue')
        await choose()
        await click(t('更换服务', 'Switch provider'))
        await p.locator('.pa-card').waitFor()
        await click(t('断开', 'Disconnect'))
        await p
          .locator('.pa-result')
          .filter({ hasText: t('已断开', 'Disconnected') })
          .waitFor()
        assert.equal((await api('connect.status')).ready, false)
        assert.deepEqual(errors, [])
        run.steps.push('disconnect from within reader')
        console.log(lang, run.steps.length, 'passed')
      },
      { lang, fresh: true },
    )
  } finally {
    service.closeAllConnections()
    service.close()
  }
}
;(async () => {
  for (const lang of ['en', 'zh']) await test(lang)
  report.passed = true
  fs.writeFileSync(path.join(output, artifact('agent-ui.json')), JSON.stringify(report, null, 2) + '\n')
})().catch((e) => {
  console.error(JSON.stringify(report.runs.map((r) => [r.lang, r.steps.length])))
  console.error(e)
  process.exitCode = 1
})
