// Opt-in desktop journey. Costs quota only with --live-luna. Keep the renderer
// offline and use a fresh library containing exactly the public English guide.
import { _electron } from 'playwright'
import { resolve, join } from 'node:path'
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import waitForDesktopWindow from '../tests/desktop-window.cjs'
import { checkPassage } from '../src/translator.js'

const root = resolve(process.argv.find((v) => v.startsWith('--root='))?.slice(7) || '.')
const live = process.argv.includes('--live-luna')
const id = 'e972d62e608661f7b780dd74575a9712b972677ee1b041d1a8b607b7a9798aa7'
assert.equal(
  createHash('sha256')
    .update(readFileSync(join(root, 'sample/PaperViz-Guide-en.pdf')))
    .digest('hex'),
  id,
)
mkdirSync('tmp', { recursive: true })
const home = mkdtempSync(resolve('tmp/perf-translation-ui-'))
const app = await _electron.launch({ args: [root], env: { ...process.env, PV_HOME: home, PV_LANG: 'en' } })
try {
  const p = await app.firstWindow()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 900))
  await p.context().setOffline(true)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  const api = (op, data) => p.evaluate(([op, data]) => window.pv.call(op, data), [op, data])
  const button = (name) => p.getByRole('button', { name, exact: true }).first()
  await waitForDesktopWindow(app, p)
  const skip = p.locator('[data-skip-setup]')
  if (await skip.isVisible()) await skip.click()
  await p.locator('.pv-welcome').waitFor({ state: 'hidden' })
  const model = 'gpt-6-luna',
    effort = 'medium'
  if (live) {
    const status = await api('connect.save', {
      linked: true,
      provider: 'codex',
      translation: 'codex',
      choices: { codex: { model, effort } },
    })
    assert(
      status.translationReady && status.translationModel === model && status.translationEffort === effort,
    )
    await p.reload()
    await p.locator('.app').waitFor()
  }
  await p.locator('.book .cover').first().waitFor()
  assert.deepEqual(
    (await api('list')).papers.map((row) => row.id),
    [id],
  )
  await p.locator('.book .cover').first().click()
  await p.locator('.page[data-page="1"][data-ready=true]').waitFor()
  await p.locator('[data-tool=translate]').click()
  await button('Paper').click()
  await p.waitForFunction(async (id) => (await window.pv.call('pages', { id })).length === 11, id)
  const pages = await api('pages', { id })
  const blocks = pages.reduce((n, p) => n + p.blocks.length, 0)
  assert.equal(blocks, 200)
  const start = button(live ? 'Translate all' : 'Connect a provider')
  await start.waitFor()
  if (live) {
    console.log('Starting from a fresh index, cold Codex connection')
    const clock = await start.evaluate(
      async (b) => {
        const start = performance.now()
        let first,
          ready = 0,
          high = 0,
          opened = false
        b.click()
        while (performance.now() - start < 360000) {
          await new Promise(requestAnimationFrame)
          const el = document.querySelector('.pv-translation')
          const step = el.dataset.phase
          if (['failed', 'paused', 'cancelled'].includes(step))
            throw Error(el.querySelector('.warn')?.textContent || step)
          const ring = el.querySelector('[role=progressbar]')
          const n = Number(ring?.dataset.saved ?? ring?.getAttribute('aria-valuenow'))
          if (n > high) {
            high = n
            if (n > 0) first ??= performance.now() - start
          }
          const sheet = el.querySelector('.pv-sheet[data-leaf="1"][data-ready=true]')
          // The bundled guide uses Type 3 fonts. They must stay intact.
          // Open the same paragraph's note on both builds and require its
          // actual Chinese translation to be visible for two frames.
          const note = sheet?.querySelector('[data-key="zh-1-5"] .pv-note')
          if (!opened && step === 'complete' && note) {
            note.click()
            opened = true
          }
          const text = el.querySelector('.pv-pair .translated')
          const visible =
            step === 'complete' &&
            sheet?.querySelector('canvas') &&
            sheet.querySelector('.pv-ink') &&
            !el.querySelector('.pv-translation-wait') &&
            text &&
            /\p{Script=Han}/u.test(text.textContent) &&
            text.getBoundingClientRect().height > 0
          ready = visible ? ready + 1 : 0
          if (ready === 2)
            return { ms: Math.round(performance.now() - start), firstProgress: Math.round(first), high }
        }
        throw Error('No readable page')
      },
      undefined,
      { timeout: 370000 },
    )
    const row = (await api('records', { id })).tr[0]
    const issues = {}
    for (const page of pages)
      for (const [i, b] of page.blocks.entries()) {
        const key = 'zh-' + page.num + '-' + i
        assert.equal(row.sources[key], b.text)
        assert(row.items[key].trim())
        const issue = checkPassage(b.text, row.items[key]).issue
        if (issue) (issues[issue] ??= []).push(key)
      }
    console.log(JSON.stringify({ model, effort, ...clock, blocks, issues }))
    assert.equal(await p.locator('.pv-pair .translated').innerText(), row.items['zh-1-5'])
    await p.screenshot({ path: join(home, 'translated.png'), scale: 'css' })
    if (process.argv.includes('--question')) {
      await p.locator('[data-tool=chat]').click()
      const nav = p.locator('.pageNav input')
      await nav.fill('5')
      await nav.press('Enter')
      await p.locator('.page[data-page="5"][data-ready=true]').waitFor()
      const q = p.locator('.composer textarea:visible')
      await q.fill(
        'Compare the two median times in Table 1 using digits. Does this establish better comprehension? Cite the page.',
      )
      await button('Ask').click()
      const result = p.locator('.turn.assistant')
      await result.locator('button.cite').first().waitFor({ timeout: 60000 })
      await button('Ask').waitFor()
      const value = await result.innerText()
      assert(/12/.test(value) && /\b7\b/.test(value) && /\[p\. 5\]/.test(value))
      assert(/not |no[., ]|cannot|neither/i.test(value))
      await result.locator('.source-number').filter({ hasText: /^12$/ }).first().click()
      await p.locator('.number-sources button mark').first().waitFor()
      console.log('Verified medians, limitation, page citation and source hit')
    }
  } else
    console.log(
      'Verified the isolated guide, complete index and translation entry without invoking any provider',
    )
  assert.deepEqual(errors, [])
} finally {
  await app.close()
}
