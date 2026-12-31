'use strict'
// Restore malformed historical messages in a fresh synthetic library.
// A loopback transport records the request shape without contacting any model.
const { openPractice, seedPractice } = require('../practice.cjs')
const fs = require('node:fs'),
  http = require('node:http'),
  path = require('node:path')
const assert = require('node:assert/strict')
const { withReader, installed, artifact } = require('./dev.cjs')
const report = {
  recordedAt: new Date().toISOString(),
  build: installed ? 'macOS DMG' : 'development',
  checks: [],
}
const check = (condition, description) => {
  assert(condition, description)
  report.checks.push(description)
}
async function main() {
  let request
  const server = http.createServer(async (req, res) => {
    let buffer = ''
    for await (const chunk of req) buffer += chunk
    if (req.url !== '/v1/chat/completions') return res.writeHead(404).end()
    request = JSON.parse(buffer)
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(
      JSON.stringify({ choices: [{ message: { content: 'Local reply [p. 1]' }, finish_reason: 'stop' }] }),
    )
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  try {
    await withReader(
      async ({ p, api, click, dmg, root }) => {
        const errors = []
        p.on('pageerror', (e) => errors.push(e.message))
        report.dmg = dmg
        const base = 'http://127.0.0.1:' + server.address().port + '/v1'
        await api('connect.save', { provider: 'local', local: { base, model: 'local-recovery' } })
        await p.reload()
        await p.locator('.app').waitFor()
        const paper = (await seedPractice(api)).id
        const save = (id, value) => api('save', { paper, id, kind: 'chat', value })
        await save('intact', {
          title: 'Original',
          messages: [{ role: 'user', content: 'An intact conversation' }],
        })
        await save('missing', { title: 'Missing all messages' })
        await save('mixed', {
          title: 'Mixed',
          threadId: 'discard',
          route: JSON.stringify(['local', 'local-recovery', base]),
          messages: [
            null,
            { role: 'user', content: 'Recoverable text' },
            { role: 'assistant', content: { invalid: true } },
            { role: 'assistant', content: '[p. incomplete citation', model: { missing: true } },
            { role: 'unknown', content: 'ignore' },
          ],
        })
        const read = async () => (await api('records', { id: paper })).chat
        const originals = await read()
        await openPractice(p)
        const openChat = async () => {
          await p.locator('.page[data-ready=true][data-page="1"]').waitFor()
          const toggle = p.locator('[data-tool="chat"]')
          if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click()
          await p.locator('[data-chat-recovery]').waitFor()
        }
        await openChat()
        check(
          (await p.locator('.chat').innerText()).includes('An intact conversation'),
          'Intact conversation available',
        )
        check(
          (await p.locator('[data-chat-recovery]').innerText()).includes('Back up'),
          'Recovery warning visible',
        )
        await click('Backup settings')
        await p.getByRole('button', { name: 'Back up', exact: true }).waitFor()
        await p.keyboard.press('Escape')
        const sessions = p.getByLabel('Sessions', { exact: true })
        await sessions.click()
        await p.locator('.history-open').filter({hasText:'Recovered · Mixed'}).click()
        check(
          (await p.locator('.chat').innerText()).includes('Recoverable text'),
          'Readable fragment preserved',
        )
        assert.deepEqual(await read(), originals)
        check(!request, 'No automatic resubmission')
        await p.locator('.composer textarea').fill('New question')
        await p.locator('.composer textarea').press('Enter')
        await p.locator('.chat .cite').waitFor()
        await p.locator('.chat[aria-busy=false]').waitFor()
        check(
          request.messages.length === 2 && !JSON.stringify(request.messages).includes('Recoverable text'),
          'Recovered content excluded from new provider context',
        )
        const rows = await read()
        for (const row of originals)
          assert.deepEqual(
            rows.find((x) => x.id === row.id),
            row,
          )
        const copy = rows.find((x) => x.recoveredFrom === 'mixed')
        check(
          copy && copy.id !== 'mixed' && copy.messages.at(-1).content.includes('Local reply'),
          'New copy stored without touching any source rows',
        )
        await click('Back to desk')
        await p.locator('button.resume').click()
        await openChat()
        await sessions.click()
        check((await p.locator('.history-open').count()) === 2, 'One recovery copy after reopening')
        assert.deepEqual(errors, [])
        report.passed = true
        fs.writeFileSync(
          path.join(root, 'docs/connect', artifact('chat-recovery.json')),
          JSON.stringify(report, null, 2) + '\n',
        )
        console.log(report.checks.length, 'chat recovery checks passed')
      },
      { fresh: true },
    )
  } finally {
    server.closeAllConnections()
    server.close()
  }
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
