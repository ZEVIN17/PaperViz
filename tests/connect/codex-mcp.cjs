'use strict'
// Run a real, unauthenticated Codex App Server as an external MCP client.
// The only configured server is the temporary PaperViz profile. No model turn or account calls.
const { openPractice, practiceOnly } = require('../practice.cjs')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { withMcpClient } = require('./isolated-mcp.cjs')
const { withReader, installed, artifact } = require('./dev.cjs')
const report = {
  recordedAt: new Date().toISOString(),
  build: installed ? 'macOS DMG' : 'development',
  protocol: 'codex app-server --stdio → mcpServer/tool/call → PaperViz MCP stdio → local bridge',
  calls: [],
  checks: [],
  modelTurns: 0,
}
const check = (s) => {
  report.checks.push(s)
  console.log(s)
}
async function probe({ p, api, temp, click, dmg }) {
  report.dmg = dmg
  await openPractice(p)
  await p.locator('.page[data-ready=true][data-page="1"]').waitFor()
  const id = practiceOnly((await api('list')).papers).id
  await click('Settings')
  await click('CLI · MCP')
  // This scenario checks library search and navigation beyond the excerpt.
  await p.getByLabel('Tool access', { exact: true }).selectOption('library')
  await click('Enable local tools')
  await click('Show setup')
  await withMcpClient({ p, temp, report, check }, async (tool) => {
    const papers = await tool('search', { q: 'The Reading Gap' })
    assert.equal(papers.length, 1)
    assert.equal(papers[0].id, id)
    assert.equal(papers[0].path, undefined)
    assert.match(await tool('selection', {}, true), /No shared selection/)
    check('The client found sample metadata. An unshared excerpt was denied.')
    await click('Close')
    const span = p
      .locator('.page[data-page="1"] .textLayer span')
      .filter({ hasText: 'A return anchor' })
      .first()
    await span.scrollIntoViewIfNeeded()
    const b = await span.boundingBox()
    await p.mouse.move(b.x + 1, b.y + b.height / 2)
    await p.mouse.down()
    await p.mouse.move(b.x + b.width * 0.63, b.y + b.height / 2, { steps: 16 })
    await p.mouse.up()
    await click('Share selection with agent')
    const selection = await tool('selection')
    assert.equal(selection.paper, id)
    assert.match(selection.text, /return anchor/)
    const quote = { paper: id, page: 1, text: selection.text }
    assert.equal((await tool('verify', quote)).matched, true)
    assert.equal(
      (await tool('verify', { ...quote, text: 'This string does not appear in the sample.' })).matched,
      false,
    )
    check(
      'A pointer-selected excerpt was shared and tested against one positive and one negative quotation.',
    )
    const draft = await tool('draft', { paper: id, body: 'Check the return anchor.' })
    assert.equal(draft.status, 'pending')
    const records = await api('records', { id })
    assert.equal(records.drafts.length, 1)
    assert.equal(records.drafts[0].body, 'Check the return anchor.')
    assert(!records.note)
    check('The MCP draft was held for review without a note edit.')
    await tool('open', { paper: id, page: 3 })
    await p.waitForFunction(
      () => document.querySelector('.pageNav input[aria-label="Page"]')?.value === '3',
    )
    check('The navigation tool moved the reader from page 1 to page 3.')
    await click('Settings')
    await click('CLI · MCP')
    await click('Clear selection')
    assert.match(await tool('selection', {}, true), /No shared selection/)
    await click('Disconnect')
    await p.getByRole('button', { name: 'Enable local tools' }).waitFor()
    assert.match(await tool('search', {}, true), /Enable external agents/)
    await click('Enable local tools')
    await p.getByRole('button', { name: 'Disconnect' }).waitFor()
    assert.deepEqual(
      (await tool('search', { q: 'The Reading Gap' })).map((paper) => paper.id),
      [id],
    )
    assert.match(await tool('selection', {}, true), /No shared selection/)
    check(
      'Revocation blocked selection, disconnect blocked all access, and reconnect left the previous excerpt private.',
    )
    report.passed = true
  })
}
withReader(probe)
  .then(() =>
    fs.writeFileSync(
      path.join(__dirname, '../../docs/connect', artifact('codex-mcp.json')),
      JSON.stringify(report, null, 2) + '\n',
    ),
  )
  .catch((e) => {
    console.error(e.stack)
    process.exitCode = 1
  })
