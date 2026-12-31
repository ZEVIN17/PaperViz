'use strict'
// Only the number of windows is saved. No paper, prompt or usage percentage is transmitted by this test.
const { openPractice } = require('../practice.cjs')
const fs = require('node:fs'),
  path = require('node:path')
const assert = require('node:assert/strict')
const { withReader, installed, artifact } = require('./dev.cjs')
async function main() {
  if (!process.argv.includes('--chatgpt')) throw Error('Requires --chatgpt.')
  await withReader(
    async ({ p, click, api, root, dmg }) => {
      await assert.rejects(api('connect.usage'), /Allow Codex/)
      const menu = await api('connect.models', { provider: 'codex' })
      assert.equal(menu.identity, 'chatgpt')
      await api('connect.save', {
        linked: true,
        provider: 'codex',
        choices: { codex: { enabled: true, model: menu.items[0].id } },
      })
      await p.reload()
      await openPractice(p)
      await p.locator('.page[data-ready=true][data-page="1"]').waitFor()
      await p.locator('[data-tool=chat]').click()
      await click('Choose model')
      await click('Usage')
      const result = p.locator('.pa-model-pop [role=status]')
      await result
        .filter({ hasText: /Usage updated|No usage information available|Usage is unavailable/ })
        .waitFor({ timeout: 22000 })
      const d = await api('connect.status')
      const report = {
        recordedAt: new Date().toISOString(),
        build: installed ? 'macOS DMG' : 'development',
        dmg,
        status: await result.innerText(),
        windows: d.catalog.limits.length,
        initialWindows: menu.limits.length,
      }
      for (const window of d.catalog.limits) {
        assert(Object.keys(window).every((k) => ['usedPercent', 'minutes', 'reset'].includes(k)))
        assert(Number.isFinite(window.usedPercent))
      }
      await api('connect.disconnect', { provider: 'codex' })
      await assert.rejects(api('connect.usage'), /Allow Codex/)
      report.revoked = true
      fs.writeFileSync(
        path.join(root, 'docs/connect', artifact('usage.json')),
        JSON.stringify(report, null, 2) + '\n',
      )
      console.log(report)
    },
    { fresh: true },
  )
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
