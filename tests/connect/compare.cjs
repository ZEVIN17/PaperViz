'use strict'
const { openPractice, practiceOnly } = require('../practice.cjs')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { createCodex } = require('../../desktop/connect/codex.cjs')
const { format } = require('../../desktop/connect/ai.cjs')
const { install } = require('./install.cjs')
async function compare({ launch, root, sha256 }) {
  if (!process.argv.includes('--chatgpt')) throw new Error('Requires --chatgpt')
  const sample = require('../translation-layout/cc0.json').input
  const pdf = path.join(__dirname, '../../sample/The-Reading-Gap.pdf')
  assert.equal(
    require('node:crypto').createHash('sha256').update(fs.readFileSync(pdf)).digest('hex'),
    sample,
    'Unexpected fixture bytes',
  )
  const { p } = await launch()
  await openPractice(p)
  let pages = []
  for (let i = 0; i < 100 && pages.length < 4; i++) {
    await p.waitForTimeout(100)
    pages = await p.evaluate(
      async (id) => (await window.pv.call('pages', { id })).map((pg) => pg.body),
      sample,
    )
  }
  const source = pages.map((text, i) => '[p. ' + (i + 1) + '] ' + text).join('\n')
  const loaded = await p.evaluate(async () => (await window.pv.call('list')).papers)
  assert.equal(practiceOnly(loaded).id, sample)
  execFileSync('pdftoppm', ['-r', '120', '-png', pdf, path.join(root, 'page')])
  const images = pages.map(
    (_, i) =>
      'data:image/png;base64,' +
      fs.readFileSync(path.join(root, 'page-' + (i + 1) + '.png')).toString('base64'),
  )
  console.log({ source: source.length, pages: pages.length, images: images.map((i) => i.length) })
  assert(source.length > 3000)
  assert.equal(images.length, 4)
  const isolated = path.join(root, 'isolated')
  fs.mkdirSync(isolated)
  const c = createCodex({ cwd: isolated })
  const question =
    'In at most 70 words, report both means and their difference from Table 1. Are the observations real? Can the result isolate the effect of a quotation? Does it establish better comprehension? Cite pages.'
  const report = {
    recordedAt: new Date().toISOString(),
    sha256,
    question,
    sample,
    source: 'The Reading Gap · CC0 · 4 pages',
    effort: null,
    limitation:
      'Visual proxy only. The isolated stdio protocol has no binary PDF input. Rendered pages at 120 dpi. One online run each, after account check. No monetary price was returned.',
    results: [],
  }
  try {
    assert.equal(await c.test(), 'chatgpt')
    const catalog = await c.models()
    assert.equal(catalog.identity, 'chatgpt')
    const available = catalog.items.filter((m) => m.vision === true && m.effort?.length)
    const model = available.find((m) => m.default) || available[0]
    assert(model, 'A common model with image input and a reported effort menu is required.')
    report.requestedModel = model.id
    report.effort = model.effort.includes('low') ? 'low' : model.defaultEffort || model.effort[0]

    for (const mode of ['indexed-text', 'rendered-pages']) {
      const result = { mode }
      report.results.push(result)
      const start = performance.now()
      const job = format(
        {
          lang: 'en',
          question,
          context: mode === 'indexed-text' ? source : 'Four pages attached as images, in order.',
        },
        false,
      )
      result.textChars = job.text.length
      console.log(result.mode, job.text.length)
      const { text } = await c.run({
        ...job,
        ephemeral: true,
        model: report.requestedModel,
        effort: report.effort,
        image: mode === 'rendered-pages' ? images : undefined,
        signal: AbortSignal.timeout(150000),
        emit: (event) => {
          if (event.type === 'model') result.model = event.model
          if (event.type === 'delta') result.firstDeltaMs ??= Math.round(performance.now() - start)
          if (event.type === 'usage') result.usage = event.usage
        },
      })
      result.answer = text
      result.wallMs = Math.round(performance.now() - start)
      console.log(result)
    }
    assert.equal(report.results[0].model, report.results[1].model)
    assert.equal(report.results[0].model, report.requestedModel)
    fs.writeFileSync(
      path.join(__dirname, '../../docs/connect/comparison.json'),
      JSON.stringify(report, null, 2) + '\n',
    )
  } finally {
    c.disconnect()
  }
}
install(compare).catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
