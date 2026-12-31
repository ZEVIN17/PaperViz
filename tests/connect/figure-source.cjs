'use strict'
// Real Reader/Notes/Vision controls, disposable sample library and local transport fixture.
const { openPractice, practiceOnly } = require('../practice.cjs')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const assert = require('node:assert/strict')
const { withReader, installed, artifact } = require('./dev.cjs')
const report = {
  recordedAt: new Date().toISOString(),
  build: installed ? 'macOS DMG' : 'development',
  cases: [],
}
const received = []
const service = http.createServer(async (req, res) => {
  let body = ''
  for await (const chunk of req) body += chunk
  if (req.url !== '/v1/chat/completions') return res.writeHead(404).end()
  const sent = JSON.parse(body).messages.at(-1).content
  const text = JSON.parse(sent[0].text)
  const image = sent[1].image_url.url
  received.push({ image, text: text.source })
  res.writeHead(200, { 'Content-Type': 'application/json' })
  res.end(
    JSON.stringify({ choices: [{ message: { content: 'Fixture reply [p. 3]' }, finish_reason: 'stop' }] }),
  )
})
async function run() {
  await new Promise((r) => service.listen(0, '127.0.0.1', r))
  try {
    await withReader(
      async ({ p, root, api, click, dmg }) => {
        report.dmg = dmg
        const errors = []
        p.on('pageerror', (e) => errors.push(e.message))
        const fixture = 'my synthetic local label'
        const prior = 'legacy pin title'
        await api('connect.save', {
          provider: 'local',
          local: { base: 'http://127.0.0.1:' + service.address().port + '/v1', model: 'vision-fixture' },
        })
        await p.reload()
        await openPractice(p)
        const { papers } = await api('list')
        const { id } = practiceOnly(papers)
        async function vision() {
          await p.locator('.page[data-ready=true][data-page="1"]').waitFor()
          const toggle = p.locator('[data-tool="vision"]')
          if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click()
          await p.locator('.crop img').waitFor()
        }
        const source = () => p.locator('.crop img').getAttribute('src')
        const inspect = async (name, image, linked = true) => {
          const index = received.length
          await click('Ask about figure')
          await p.waitForFunction(() => document.querySelector('.composer textarea')?.value.length > 0)
          const prompt = await p.locator('.pa-selection').innerText()
          assert(!prompt.includes(fixture) && !prompt.includes(prior))
          assert.equal(received.length, index)
          await p.locator('.composer textarea').fill('Check diagram')
          await p.locator('.composer textarea').press('Enter')
          await p.locator('.turn.assistant').nth(index).waitFor()
          await p.locator('.chat[aria-busy=false]').waitFor()
          const { image: sent, text } = received[index]
          assert(!text.includes(fixture) && !text.includes(prior))
          assert(text.startsWith('[p. 3]'))
          if (linked) assert(text.includes('The landing line differs.'))
          if (image) assert.equal(sent === image, true, 'Sent image differs from the displayed image')
          report.cases.push({
            name,
            direction: 'chat',
            bytes: Buffer.from(sent.split(',')[1], 'base64').length,
            sourceCaption: text.includes('The landing line differs.'),
            withheldTitle: true,
            sameAsPreview: image ? sent === image : undefined,
          })
          await vision()
        }
        async function notes(name, image, title, linked = true) {
          const index = await p.locator('.editor blockquote').count()
          await p.locator('.v-actions button[title="Quote in notes"]').click()
          const note = p.locator('.editor blockquote').nth(index)
          await note.waitFor()
          const body = await note.innerText()
          if (linked) assert(body.includes('The landing line differs.'))
          assert(body.includes('Pin title · ' + title))
          assert((await note.locator('img').getAttribute('src')) === image)
          const link = new URL(await note.locator('a').getAttribute('href'))
          assert.equal(link.searchParams.get('page'), '3')
          assert(!link.searchParams.get('text').includes(title))
          if (linked) assert(link.searchParams.get('text').startsWith('Fig. 1.'))
          report.cases.push({
            name,
            direction: 'notes',
            separateTitle: true,
            sameAsPreview: true,
            linkToSource: true,
          })
          await vision()
        }
        await vision()
        const figure = await source()
        await click('Figure options')
        await p.locator('.v-field').fill(fixture)
        await click('Pin with title')
        await p.locator('.v-pins summary').click()
        await p.locator('.v-pins').getByText(fixture, { exact: true }).waitFor()
        await inspect('named source', figure)
        await notes('named source', figure, fixture)
        await click('Show full page')
        const entire = await source()
        assert(entire !== figure)
        await inspect('full page', entire)
        await notes('full page', entire, fixture)
        await click('Show full page')
        await click('Select a region')
        const crop = await p.locator('.crop img').boundingBox()
        await p.mouse.move(crop.x + crop.width * 0.15, crop.y + crop.height * 0.2)
        await p.mouse.down()
        await p.mouse.move(crop.x + crop.width * 0.69, crop.y + crop.height * 0.55, { steps: 8 })
        await p.mouse.up()
        await p.getByRole('button', { name: 'Clear region' }).waitFor()
        await inspect('subregion', null)
        assert(received.at(-1).image.length < figure.length)
        const records = await api('records', { id })
        const current = records.pins[0].items[0]
        assert(current.sourceText.includes('The landing line differs.'))
        assert.equal(current.pinTitle, fixture)
        await click('Back to desk')
        const legacy = { id: 'legacy', paper: id, text: prior, page: 3, image: figure, rect: current.rect }
        await api('save', { paper: id, kind: 'pins', id: 'all', value: { items: [current, legacy] } })
        await p.locator('button.resume').click()
        await vision()
        await p.locator('.v-pins summary').click()
        await p.locator('.v-pins').getByText(fixture, { exact: true }).click()
        await inspect('reopened named pin', figure)
        await notes('reopened named pin', figure, fixture)
        await p.locator('.v-pins').getByText(prior, { exact: true }).click()
        await inspect('reopened legacy pin without a known caption', figure, false)
        await notes('reopened legacy pin without a known caption', figure, prior, false)
        assert.deepEqual(errors, [])
        report.passed = true
        fs.writeFileSync(
          path.join(root, 'docs/connect', artifact('figure-source.json')),
          JSON.stringify(report, null, 2) + '\n',
        )
        console.log(report.cases.length, 'desktop source checks passed')
      },
      { fresh: true },
    )
  } finally {
    service.closeAllConnections()
    service.close()
  }
}
run().catch((e) => {
  console.error('Cases completed', report.cases.length, e)
  process.exitCode = 1
})
