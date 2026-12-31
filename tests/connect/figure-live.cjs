'use strict'
// Explicit opt-in only. Uses one existing ChatGPT subscription turn, and only the CC0 fixture.
const { openPractice, practiceOnly } = require('../practice.cjs')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const assert = require('node:assert/strict')
const { withReader, installed, artifact } = require('./dev.cjs')
async function run() {
  if (!process.argv.includes('--chatgpt'))
    throw Error('Requires explicit --chatgpt. Never invoke a metered API.')
  await withReader(
    async ({ p, root, click, api, dmg }) => {
      const allowed = crypto
        .createHash('sha256')
        .update(fs.readFileSync(path.join(root, 'sample/The-Reading-Gap.pdf')))
        .digest('hex')
      assert.equal(allowed, require('../translation-layout/cc0.json').input, 'Unexpected fixture bytes')
      const meta = await api('connect.models', { provider: 'codex' })
      assert.equal(meta.identity, 'chatgpt', 'ChatGPT only. No metered key is supported here.')
      const row =
        meta.items.find((m) => m.default && m.vision === true && m.effort.length) ||
        meta.items.find((m) => m.vision === true && m.effort.length)
      assert(row, 'No model explicitly reports both image support and a reasoning setting.')
      const requested = row.effort[0]
      await api('connect.save', {
        linked: true,
        provider: 'codex',
        choices: { codex: { enabled: true, model: row.id, effort: requested } },
      })
      await p.reload()
      await openPractice(p)
      await p.locator('.page[data-ready=true][data-page="1"]').waitFor()
      const list = await api('list')
      assert.equal(practiceOnly(list.papers).id, allowed)
      await p.locator('[data-tool=vision]').click()
      const picture = p.locator('.crop img')
      await picture.waitFor()
      const bounds = await picture.evaluate((img) => ({
        width: img.naturalWidth,
        height: img.naturalHeight,
      }))
      const bytes = Buffer.from((await picture.getAttribute('src')).split(',')[1], 'base64')
      const source = await p.locator('.v-caption').innerText()
      assert.match(source, /Fig\. 1\. The page is the same/)
      await click('Figure options')
      await p.locator('.v-field').fill('private-fixture-title')
      await p.keyboard.press('Escape')
      await click('Ask about figure')
      const message = p.locator('.composer textarea')
      await p.waitForFunction(() => document.querySelector('.composer textarea')?.value.length > 0)
      const prompt = await p.locator('.pa-selection').innerText()
      assert(prompt.startsWith('[p. 3] Fig. 1.'))
      assert(!prompt.includes('private-fixture-title'))
      const query =
        'Use the diagram to name both rows and count the bars in each middle chart. In the far-right page icons, give the color of each highlighted line and its position counted from the top. Cite the page. Separate one limitation of this visual. Be concise.'
      await message.fill(query)
      await p.evaluate(() => {
        window.fixtureCounters = { deltas: 0 }
        window.pv.watch((e) => {
          if (e.type === 'delta') window.fixtureCounters.deltas++
          if (e.type === 'model') window.fixtureCounters.model = e.model
          if (e.type === 'usage') window.fixtureCounters.tokens = e.usage?.totalTokens
        })
      })
      assert.equal((await api('connect.test', { provider: 'codex' })).detail, 'Codex · chatgpt')
      const started = Date.now()
      await message.press('Enter')
      await p.locator('.turn.assistant').waitFor()
      await p.locator('.chat[aria-busy=false]').waitFor({ timeout: 130000 })
      const failure = await p.locator('.chat [role="alert"]').allTextContents()
      assert.equal(failure.length, 0, failure.join(' ').slice(0, 160))
      const answer = await p.locator('.turn.assistant > div').first().innerText()
      const counters = await p.evaluate(() => window.fixtureCounters)
      const result = {
        recordedAt: new Date().toISOString(),
        build: installed ? 'macOS DMG' : 'development',
        dmg,
        pdf: allowed,
        figure: {
          page: 3,
          ...bounds,
          bytes: bytes.length,
          sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
          caption: source,
        },
        requestedModel: row.id,
        chosenEffort: requested,
        wallMs: Date.now() - started,
        ...counters,
        query,
        answer,
      }
      await api('connect.disconnect', { provider: 'codex' })
      result.checks = {
        liveModel: !!counters.model && counters.deltas > 0,
        rowLabels: /page number/i.test(answer) && /return anchor/i.test(answer),
        bars: /\b(?:four|4)\b/i.test(answer),
        highlightColors:
          /(?:rust|red|brown|orange|ochre|copper|brick|terracotta)/i.test(answer) &&
          /(?:green|teal|turquoise|cyan)/i.test(answer),
        position:
          /top|first|1st|line 1/i.test(answer) && /fourth|4th|line 4|second.from.the.bottom/i.test(answer),
        page: /\[p\.\s*3\]/i.test(answer),
      }
      result.passed = Object.values(result.checks).every(Boolean)
      fs.writeFileSync(
        path.join(root, 'docs/connect', artifact('figure-live.json')),
        JSON.stringify(result, null, 2) + '\n',
      )
      console.log(result)
      assert(result.passed, 'Inspect the response against the original figure.')
    },
    { fresh: true },
  )
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
