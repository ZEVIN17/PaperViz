'use strict'
// The optional exercise is a real, pinned CC0 import. Never send the first
// library row to a provider: a new library also contains the product guide.
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const practiceId = require('./translation-layout/cc0.json').input
const practiceFile = path.resolve(__dirname, '../sample/The-Reading-Gap.pdf')

function checkedBytes() {
  const bytes = fs.readFileSync(practiceFile)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), practiceId, 'Unexpected CC0 fixture bytes')
  return bytes
}

function practiceOnly(papers) {
  const imported = papers.filter((p) => p.metadata?.guide !== true)
  assert.deepEqual(imported.map((p) => p.id), [practiceId], 'Expected only the pinned CC0 import')
  // Legacy upgrade profiles may have no guide.
  assert(papers.length <= 2, 'Unexpected additional guide')
  return imported[0]
}

const practiceBook = (p) => p.locator('.book').filter({ hasText: /The[ -]Reading[ -]Gap/i })

async function desk(p) {
  await p.locator('.app').waitFor()
  const skip = p.locator('[data-skip-setup]')
  if (await skip.isVisible()) {
    await skip.click()
    await require('./first-welcome.cjs')(p)
  }
  await p.locator('.pv-welcome').waitFor({ state: 'hidden' })
}

async function openPractice(p) {
  checkedBytes()
  await desk(p)
  await p.locator('input[type=file][accept=".pdf"][multiple]').setInputFiles(practiceFile)
  await p.locator('.pageNav').waitFor({ state: 'attached' })
}

async function seedPractice(api, { companion = true } = {}) {
  const paper = await api('import', {
    name: path.basename(practiceFile),
    bytes: Array.from(checkedBytes()),
    companion,
  })
  assert.equal(paper.id, practiceId, 'Imported a different document')
  return paper
}

// Translation service tests must exercise the model or replay, even when
// the source bytes match the practice PDF with a built-in translation.
async function openUntranslatedPractice(p, api) {
  await desk(p)
  const paper = await seedPractice(api, { companion: false })
  assert(!paper.metadata.sample, 'Practice translation unexpectedly enabled')
  await p.reload()
  await desk(p)
  await practiceBook(p).locator('.cover').click()
}

module.exports = {
  openPractice,
  seedPractice,
  openUntranslatedPractice,
  practiceId,
  practiceFile,
  practiceOnly,
  practiceBook,
}
