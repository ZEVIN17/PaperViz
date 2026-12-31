// node bench/perf-search.mjs built-baseline-dir built-candidate-dir
// Compare five AB/BA pairs of twenty searches, checking two successive frames.
'use strict'
const { launch, binary } = require('../tests/nightly/fixture.cjs')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const assert = require('node:assert/strict')

async function measure(field, passages) {
  await document.fonts.ready
  const tick = () => new Promise(requestAnimationFrame)
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  const times = []
  const idle = []
  for (let i = 0; i < 15; i++) idle.push(await tick())
  for (let i = -2; i < 20; i++) {
    const num = i + (passages ? 150 : 1500)
    const expected = 'Methods ' + (num % 420)
    const text = (passages ? '检验。' : 'Reading ') + num
    // Scripted settled inputs, not an estimate of physical typing speed.
    await new Promise((resolve) => setTimeout(resolve, 40))
    await tick()
    const start = performance.now()
    setter.call(field, text)
    field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }))
    await Promise.resolve()
    if (!passages && !document.querySelector('.books').inert) throw Error('Stale covers still active')
    let good = 0
    while (good < 2) {
      await tick()
      const hits = document.querySelectorAll(
        passages ? '.pass-hit .pass-source' : '.books:not([inert]) .cover',
      )
      const first = hits[0]
      const correct = passages
        ? hits.length === 3 &&
          [...hits].every(
            (hit, i) =>
              hit.querySelector('strong').title === expected &&
              hit.querySelector('small').innerText.endsWith('p. ' + (i + 1)) &&
              hit.querySelector('mark').innerText === text,
          )
        : hits.length === 1 && first.title === expected
      if (
        correct &&
        first.checkVisibility({ opacityProperty: true }) &&
        first.getBoundingClientRect().top < innerHeight &&
        first.getBoundingClientRect().bottom > 0 &&
        field.value === text
      )
        good++
      else good = 0
      if (performance.now() - start > 5000) throw Error('Search did not settle: ' + expected)
    }
    times.push(performance.now() - start)
  }
  return { times, idle: idle.slice(1).map((ms, i) => ms - idle[i]) }
}

async function trial(entry, library) {
  const home = mkdtempSync(join(tmpdir(), 'pv-desk-'))
  try {
    const db = library(join(home, 'Library'))
    db.set('prefs', { introduced: true, lang: 'en' })
    db.close()
    const { p, app, errors, runtime } = await launch({ home, entry, lang: 'en', skip: false })
    try {
      const field = p.locator('.top input[type=search]')
      await p.locator('.cover').first().waitFor()
      await field.focus()
      const measurements = await field.evaluate(measure, false)
      await field.press('Alt+Enter')
      await p.locator('.desk-note-hit').filter({ hasText: 'Reading 1519' }).waitFor()
      await p.keyboard.press('Escape')
      await field.fill('')
      await p.locator('.books:not([inert]) .cover').nth(2).waitFor()
      await field.focus()
      const cdp = await p.context().newCDPSession(p)
      await cdp.send('Input.imeSetComposition', { text: '交叉', selectionStart: 2, selectionEnd: 2 })
      await cdp.send('Input.insertText', { text: '交叉' })
      assert.equal(await field.inputValue(), '交叉')
      await p.locator('.books:not([inert]) .cover').nth(56).waitFor()
      assert.equal(await p.locator('.cover').count(), 57)
      await field.fill('Reading 1501')
      await field.fill('Reading 1502')
      await field.fill('Reading 1503')
      await p.locator('.books:not([inert]) .cover').filter({ hasText: 'Methods 243' }).waitFor()
      await p.keyboard.press('Control+k')
      const passages = p.getByRole('combobox', { name: 'Search original passages' })
      const comparison = await passages.evaluate(measure, true)
      await passages.press('ArrowDown')
      await passages.press('Shift+Enter')
      await p.locator('.pass-card').filter({ hasText: 'p. 2' }).waitFor()
      await passages.press('Escape')
      assert.deepEqual(errors, [])
      return { runtime, ...measurements, comparison }
    } finally {
      await app.close()
    }
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}
module.exports = async function compareUi(roots, library, compare) {
  assert(!binary)
  const runs = [[], []]
  for (let round = 0; round < 5; round++) {
    for (const m of round % 2 ? [1, 0] : [0, 1]) {
      const result = await trial(roots[m], library)
      runs[m].push(result)
    }
  }
  return {
    runtime: runs.map((r) => r[0].runtime),
    idleMs: compare(runs.map((r) => r.flatMap((x) => x.idle))),
    firstMs: compare(runs.map((r) => r.map((x) => x.times[0]))),
    passageMs: compare(runs.map((r) => r.flatMap((x) => x.comparison.times.slice(2)))),
    settledMs: compare(runs.map((r) => r.flatMap((x) => x.times.slice(2)))),
  }
}
