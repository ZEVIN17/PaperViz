// Leave a real, still-indexing PDF. The endpoint accepts a single public
// fixture title only. Repeated identical batches are reused by translateBlocks.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { mkdirSync, writeFileSync } from 'node:fs'
import { PDFDocument } from 'pdf-lib'
import fixture from '../nightly/fixture.cjs'
import identity from '../app-identity.cjs'

const dir = 'evidence/next/translation'
mkdirSync(dir, { recursive: true })
const label = process.env.PV_APP ? 'installed-index' : 'index'
// Keep the index active through the native screenshot and desk transition.
const n = 2700
const title = 'Index transfer'
const doc = await PDFDocument.create()
doc.setTitle(title)
for (let i = 0; i < n; i++) doc.addPage().drawText('ABSTRACT', { x: 50, y: 630, size: 20 })
const bytes = await doc.save()
const { api, app, p, click, runtime, errors, home } = await fixture.launch({ lang: 'en' })
const report = { at: new Date(), n, runtime, errors, calls: 0 }
if (runtime.packaged) await identity(app, report)
const server = createServer(async (req, res) => {
  try {
    let raw = ''
    for await (const data of req) raw += data
    const body = JSON.parse(raw)
    assert.equal(req.url, '/v1/chat/completions')
    assert.equal(req.headers.authorization, undefined)
    assert.equal(body.model, 'index-transfer')
    assert.equal(JSON.parse(body.messages.at(-1).content).source, 'ABSTRACT')
    report.calls++
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: '摘要' }, finish_reason: 'stop' }] }))
  } catch (e) {
    errors.push(e.message)
    res.writeHead(400).end()
  }
})
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port + '/v1'
  await api('connect.save', { translation: 'local', local: { model: 'index-transfer', base } })
  const { id } = await api('import', { name: title + '.pdf', bytes: [...bytes] })
  await api('patch', { id, patch: { metadata: { panel: 'translate', lensMode: 'paper' } } })
  await p.reload()
  const cover = p.locator('.cover').filter({ hasText: title }).first()
  await cover.click()
  // Small synthetic pages can finish indexing before the entrance finishes.
  // Exercise the immediate, reduced-motion view for this indeterminate stage.
  await p.emulateMedia({ reducedMotion: 'reduce' })
  report.motion = 'reduce'
  await click('Translate all')
  const parsing = p.locator('.pv-translation[data-phase="parsing"]')
  await parsing.waitFor()
  report.parsing = await parsing.locator('[role=progressbar]').getAttribute('aria-valuetext')
  assert.match(report.parsing, /pages parsed/)
  assert.equal(await parsing.locator('[role=progressbar]').getAttribute('aria-valuenow'), null)
  report.indeterminate = await parsing.locator('[role=progressbar]').evaluate((ring) => ({
    center: [...ring.children].map((node) => node.localName),
    viewBox: ring.firstElementChild?.getAttribute('viewBox'),
    text: ring.innerText,
  }))
  assert.deepEqual(report.indeterminate, { center: ['svg'], viewBox: '0 0 960 960', text: '' })
  assert.equal(await parsing.locator('.pv-folio').count(), 0)
  assert.equal(
    await parsing.locator('.pv-translation-wait').evaluate((node) => getComputedStyle(node).opacity),
    '1',
  )
  await p.screenshot({ path: dir + '/' + label + '.png', scale: 'css' })
  await click('Back to desk')
  await cover.waitFor()
  report.savedAtExit = (await api('pages', { id })).length
  assert(report.savedAtExit < n)
  const deadline = Date.now() + 25000
  while (Date.now() < deadline) {
    const latest = (await api('records', { id })).tr?.[0]
    if (Object.keys(latest?.items || {}).length === n) break
    await delay(100)
  }
  report.savedOnDesk = (await api('pages', { id })).length
  const record = (await api('records', { id })).tr[0]
  assert.equal(report.savedOnDesk, n)
  for (let i = 1; i <= n; i++) {
    assert.equal(record.sources['zh-' + i + '-0'], 'ABSTRACT')
    assert.equal(record.items['zh-' + i + '-0'], '摘要')
  }
  await cover.click()
  await p.locator('.pv-sheet[data-leaf="1"][data-ready=true]').waitFor()
  assert.equal(await p.locator('.pv-translation-wait').count(), 0)
  assert.equal(report.calls, 1)
  assert.deepEqual(errors, [])
  report.pass = true
} catch (e) {
  console.error(home)
  await p.screenshot({ path: home + '/issue.png', scale: 'css' }).catch(() => {})
  throw e
} finally {
  await app.close()
  server.closeAllConnections()
  server.close()
  writeFileSync(dir + '/' + label + '.json', JSON.stringify(report, null, 2) + '\n')
  console.log(report)
}
