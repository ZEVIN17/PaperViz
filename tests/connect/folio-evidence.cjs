'use strict'
// Only the pinned CC0 exercise, with the existing local translation replay.
// Check the actual request body received at loopback as well as the displayed text.
const { openUntranslatedPractice, practiceOnly } = require('../practice.cjs')
const fs = require('node:fs'),
  http = require('node:http'),
  path = require('node:path')
const assert = require('node:assert/strict')
const { withReader, installed, artifact } = require('./dev.cjs')
const fixture = require('../translation-layout/cc0.json')
const pairs = new Map(fixture.pages.flat().map((row) => [row.text, row.translation]))
const report = {
  recordedAt: new Date().toISOString(),
  build: installed ? 'macOS DMG' : 'development',
  mode: 'CC0 local replay',
  checks: [],
}
const check = (condition, name) => {
  assert(condition, name)
  report.checks.push(name)
}
async function main() {
  const queries = []
  const translations = []
  const server = http.createServer(async (req, res) => {
    let raw = ''
    for await (const data of req) raw += data
    if (req.url !== '/v1/chat/completions') return res.writeHead(404).end()
    const payload = JSON.parse(JSON.parse(raw).messages.at(-1).content)
    let reply
    if (payload.question) {
      queries.push(payload)
      reply = 'Verified sample [p. 1]'
    } else {
      translations.push(payload.source)
      reply = pairs.get(payload.source)
      if (!reply) return res.writeHead(400).end()
    }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: reply }, finish_reason: 'stop' }] }))
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  try {
    await withReader(
      async ({ p, click, dmg, root, api }) => {
        report.dmg = dmg
        const local = { base: 'http://127.0.0.1:' + server.address().port + '/v1', model: 'cc0-replay' }
        await api('connect.save', { provider: 'local', translation: 'local', local })
        await openUntranslatedPractice(p, api)
        await p.locator('.page[data-page="1"][data-ready=true]').waitFor()
        assert.equal(practiceOnly((await api('list')).papers).id, fixture.input)
        const folio = async () => {
          await p.locator('[data-tool=translate]').click()
          await p.locator('[data-mode=paper]').click()
          const view = p.locator('button.lens-link')
          if (await view.isVisible()) await view.click()
          await p.locator('.pv-sheet[data-leaf="1"][data-ready=true]').waitFor()
          if (!(await p.locator('.pv-inspector').isVisible()))
            await p.locator('[data-key="zh-1-6"] span').first().click()
        }
        await folio()
        await click('Translate paragraph')
        const translated = p.locator('.pv-pair .translated')
        await translated.waitFor()
        const source = await p.locator('.pv-pair .source').innerText()
        check(
          translations.length === 1 && translations[0] === source,
          'Translation receives the original paragraph',
        )
        check(
          (await translated.innerText()) === pairs.get(source),
          'Inspector separates the translated paragraph',
        )
        await click('Ask about this passage')
        const message = p.locator('.composer textarea')
        await message.waitFor()
        await p.locator('.pa-selection').waitFor()
        check(!queries.length, 'Opening the question leaves the draft unsent')
        await message.fill('Which source supports this interpretation?')
        await message.press('Enter')
        await p.locator('.chat .cite').waitFor()
        check(
          queries.length === 1 && queries[0].source.startsWith('[p. 1] ' + source),
          'The page reference is attached to the original passage',
        )
        check(
          queries[0].source.endsWith('Translated excerpt (verify) · ' + pairs.get(source)),
          'Translation is labeled separately for review',
        )
        await folio()
        await click('Quote translation')
        const block = p.locator('.editor blockquote').last()
        await block.waitFor()
        const link = new URL(await block.locator('a').getAttribute('href'))
        check(
          (await block.innerText()).includes(pairs.get(source)),
          'Note contains the selected translation',
        )
        check(
          link.searchParams.get('text') === source.slice(0, 220),
          'Note backlink uses the source paragraph',
        )
        report.passed = true
        fs.writeFileSync(
          path.join(root, 'docs/connect', artifact('folio-evidence.json')),
          JSON.stringify(report, null, 2) + '\n',
        )
        console.log(report.checks.length, 'folio source checks passed')
      },
      { fresh: true },
    )
  } finally {
    server.closeAllConnections()
    server.close()
  }
}
main().catch((e) => {
  console.error(report.checks, e)
  process.exitCode = 1
})
