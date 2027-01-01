// Electron-only translation probes. A pinned CC0 paper and an isolated profile.
// Use PV_APP=/path/to/PaperViz for a packaged build. No provider is contacted
// except this local replay. No requests or screenshots of the user's workspace.
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { PDFDocument } from 'pdf-lib'
import fixture from '../nightly/fixture.cjs'
import identity from '../app-identity.cjs'
import practice from '../practice.cjs'
import filmstrip from '../filmstrip.cjs'

const before = process.argv.includes('--before')
const label = before ? 'before' : process.env.PV_APP ? 'installed' : 'after'
const dir = 'evidence/next/translation'
mkdirSync(dir, { recursive: true })
const fixtureText = JSON.parse(readFileSync('tests/translation-layout/cc0.json'))
const id = fixtureText.input
const dictionary = new Map(fixtureText.pages.flat().map((r) => [r.text, r.translation]))
const model = 'cc0-only-' + randomUUID().slice(0, 8)
const digest = (data) => createHash('sha256').update(data).digest('hex')
const save = (name, data) => writeFileSync(join(dir, name + '.json'), JSON.stringify(data, null, 2) + '\n')
async function until(test, name, timeout = 14000) {
  const expires = Date.now() + timeout
  while (Date.now() < expires) {
    const result = await test()
    if (result) return result
    await delay(20)
  }
  throw Error('Timeout waiting for ' + name)
}
async function replay(row) {
  const gate = { hold: 2, queue: [], fail: false }
  const server = createServer(async (req, res) => {
    try {
      assert.equal(req.url, '/v1/chat/completions')
      assert.equal(req.method, 'POST')
      assert.equal(req.headers.authorization, undefined)
      let raw = ''
      for await (const part of req) raw += part
      const body = JSON.parse(raw)
      assert.equal(body.model, model)
      const { source } = JSON.parse(body.messages.at(-1).content)
      const lines = source.split('\n').map((line) => {
        const [, tag = '', text] = /^(⟦PV\d+⟧ )?(.+)$/.exec(line)
        assert(dictionary.has(text), 'Unexpected source')
        return tag + dictionary.get(text)
      })
      const request = { hash: digest(source), passages: lines.length }
      row.requests.push(request)
      if (gate.fail) {
        request.failed = true
        return res.writeHead(503).end()
      }
      if (row.requests.length >= gate.hold) {
        await new Promise((resume) => {
          gate.queue.push(resume)
          res.once('close', () => {
            request.aborted = !res.writableFinished
            gate.queue = gate.queue.filter((fn) => fn !== resume)
            resume()
          })
        })
      }
      if (res.destroyed) return
      res.setHeader('content-type', 'text/event-stream')
      res.end(
        'data: ' +
          JSON.stringify({ choices: [{ delta: { content: lines.join('\n') }, finish_reason: 'stop' }] }) +
          '\n\ndata: [DONE]\n\n',
      )
    } catch (error) {
      row.errors.push(error.message.slice(0, 120))
      res.writeHead(400).end()
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return Object.assign(gate, {
    base: 'http://127.0.0.1:' + server.address().port + '/v1',
    next() {
      gate.queue.shift()?.()
    },
    release() {
      gate.hold = Infinity
      while (gate.queue.length) gate.next()
    },
    close() {
      gate.release()
      server.closeAllConnections()
      server.close()
    },
  })
}
async function trial(width, lang) {
  const name = label + '-' + width
  const { p, api, app, runtime, errors, ready, tool, click, shot, btn, home } = await fixture.launch({
    lang,
    width: 1440,
    height: 900,
  })
  const row = { at: new Date(), name, runtime, errors, requests: [], paper: id }
  if (runtime.packaged) await identity(app, row)
  const zh = lang === 'zh'
  const t = (a, b) => (zh ? a : b)
  const server = await replay(row)
  const record = async () => (await api('records', { id })).tr?.[0]
  const count = async () => Object.keys((await record())?.items || {}).length
  // Recompute from the fixture and database, independently of the renderer.
  const savedPercent = async () => {
    const { items } = await record()
    let done = 0
    let total = 0
    for (const [page, lines] of fixtureText.pages.entries()) {
      for (const [i, { text }] of lines.entries()) {
        const saved = items['zh-' + (page + 1) + '-' + i]
        if (saved === text) continue
        total += [...text].length
        if (saved) done += [...text].length
      }
    }
    return Math.floor((done * 100) / total)
  }
  const capture = async (suffix) => {
    await p.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => a.animationName === 'pv-wait-in')
          .map((a) => a.finished),
      ),
    )
    const path = join(dir, name + '-' + suffix + '.png')
    if (['returned', 'continued', 'dark'].includes(suffix)) {
      await p.mouse.move(13, 39)
      await p.waitForFunction(() =>
        Boolean(document.querySelector('.pv-wait-text[data-fade="false"] span[data-rest=""]')),
      )
      await p.screenshot({ path, scale: 'css' })
    } else await shot(path)
  }
  const paper = () => click(t('全文', 'Paper'))
  const start = () => click(t('全文翻译', 'Translate all'))
  const pause = () => click(t('暂停翻译', 'Pause translation'))
  const resume = () => click(t('继续翻译', 'Resume'))
  const exportPDF = btn(t('双语 PDF', 'Bilingual PDF'))
  const wait = p.locator('.pv-translation-wait')
  const leaf = p.locator('.pv-sheet[data-ready=true]')
  let end
  try {
    const cdp = await p.context().newCDPSession(p)
    await cdp.send('Network.enable')
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
    await cdp.send('Network.emulateNetworkConditions', {
      offline: true,
      latency: 562.5,
      downloadThroughput: 180000,
      uploadThroughput: 84375,
    })
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height: width < 500 ? 844 : 900,
      deviceScaleFactor: 1,
      mobile: false,
    })
    if (width < 500) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false),
    )
    const route = await api('connect.save', { translation: 'local', local: { model, base: server.base } })
    assert(route.translationReady)
    await practice.openUntranslatedPractice(p, api)
    await ready()
    await tool('translate')
    await paper()
    await p.locator('.paper-prep').waitFor()
    assert.equal(await p.locator('.pv-folio').count(), 0)
    await p.evaluate(() => document.fonts.ready)
    await capture('idle')
    await p.evaluate(() => {
      const shifts = (window.shifts = [])
      new PerformanceObserver((list) => {
        for (const r of list.getEntries())
          shifts.push({
            score: r.value,
            recentInput: r.hadRecentInput,
            time: r.startTime,
            nodes: r.sources.map((s) => s.node?.className),
          })
      }).observe({ type: 'layout-shift' })
      const events = (window.stages = [])
      new MutationObserver(() => {
        const phase = document.querySelector('.pv-translation')?.dataset.phase
        if (phase && phase !== events.at(-1)?.phase) events.push({ phase, ms: performance.now() })
      }).observe(document.body, { subtree: true, attributeFilter: ['data-phase'] })
    })
    if (process.env.FFMPEG) end = await filmstrip(p, 'translation-' + name)
    const started = Date.now()
    await start()
    await until(() => server.queue.length, 'second batch')
    row.saved = await count()
    assert(row.saved > 0 && row.saved < 71)
    if (!before) {
      row.appearance = await wait.evaluate(async (panel) => {
        const enter = panel.getAnimations().find((anim) => anim.animationName === 'pv-wait-in')
        if (enter) await enter.finished
        const ring = panel.querySelector('[role=progressbar]')
        const rect = ring.getBoundingClientRect()
        const number = ring.firstElementChild
        const label = number.getBoundingClientRect()
        const font = (node) => {
          const style = getComputedStyle(node)
          return { family: style.fontFamily, size: style.fontSize, weight: style.fontWeight }
        }
        function stroke(side) {
          const layer = getComputedStyle(ring, side)
          return {
            inset: layer.top,
            width: layer.borderWidth,
            top: layer.borderTopColor,
            bottom: layer.borderBottomColor,
            duration: layer.animationDuration,
            direction: layer.animationDirection,
            timing: layer.animationTimingFunction,
          }
        }
        return {
          entrance: {
            duration: enter?.effect.getTiming().duration,
            easing: getComputedStyle(panel).animationTimingFunction,
          },
          frames: enter?.effect.getKeyframes().map(({ opacity, transform }) => ({ opacity, transform })),
          ring: [rect.width, rect.height],
          outer: stroke('::before'),
          inner: stroke('::after'),
          center: [...ring.children].map((node) => node.localName),
          offset: [
            label.x + label.width / 2 - rect.x - rect.width / 2,
            label.y + label.height / 2 - rect.y - rect.height / 2,
          ],
          percent: ring.innerText,
          number: font(number),
          quote: font(panel.querySelector('.pv-wait-text')),
          stage: font(panel.querySelector('h2')),
        }
      })
      const a = row.appearance
      assert.equal(a.entrance.duration, 800)
      assert.equal(a.entrance.easing, 'ease-out')
      assert.equal(a.frames[0].opacity, '0')
      assert.equal(a.frames[0].transform, 'translateY(10px)')
      assert.equal(a.frames[1].opacity, '1')
      assert.deepEqual(a.ring, [128, 128])
      assert.deepEqual(a.center, ['strong'])
      assert(a.offset.every((delta) => Math.abs(delta) < 1))
      assert.equal(a.percent, (await savedPercent()) + '%')
      assert.equal(a.number.size, '20px')
      assert.equal(a.number.weight, '700')
      assert(a.number.family.startsWith('"Noto Serif SC Variable"'))
      assert.equal(a.stage.size, '18px')
      assert.equal(a.quote.size, '20px')
      assert(a.quote.family.startsWith('"Kaiti SC"'))
      for (const [arc, inset, duration, direction] of [
        [a.outer, '0px', '2s', 'normal'],
        [a.inner, '12px', '1.5s', 'reverse'],
      ]) {
        assert.equal(arc.inset, inset)
        assert.equal(arc.width, '4px')
        assert.equal(arc.timing, 'linear')
        assert.equal(arc.duration, duration)
        assert.equal(arc.direction, direction)
      }
    }
    await capture('waiting')
    row.rightPdfCanvases = await p.locator('.pv-folio canvas').count()
    row.snapshot = await p.evaluate(() => ({
      width: innerWidth,
      heading: document.querySelector('.pv-translation-wait h2')?.innerText,
      quote: document.querySelector('.pv-wait-text')?.innerText,
      progress: document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow'),
    }))
    assert.equal(row.snapshot.width, width)
    if (!before) {
      assert.equal(row.rightPdfCanvases, 0)
      assert.equal(await leaf.count(), 0)
      assert.equal(Number(row.snapshot.progress), await savedPercent())
      assert.equal(Number(await wait.locator('[role=progressbar]').getAttribute('data-saved')), row.saved)
      assert(row.snapshot.quote.includes(t('你走过的每一页论文', 'Every paper')))
    }
    row.layout = await p.evaluate(async () => {
      const start = performance.now()
      const samples = []
      while (performance.now() - start < 8500) {
        const text = document.querySelector('.pv-wait-text')
        const button =
          document.querySelector('.pv-wait-actions button') ||
          document.querySelector('.pv-tr-bar button.primary')
        const r = button?.getBoundingClientRect()
        const sample = {
          ms: Math.round(performance.now() - start),
          chars: text?.innerText.length,
          opacity: text && +getComputedStyle(text).opacity,
          top: r?.top,
          left: r?.left,
          width: r?.width,
          clipped:
            !!text &&
            (text.scrollHeight > text.clientHeight + 1 || text.scrollWidth > text.clientWidth + 1),
        }
        samples.push(sample)
        await new Promise((done) => setTimeout(done, 100))
      }
      return { samples, shifts: window.shifts }
    })
    row.elapsedMs = Date.now() - started
    if (end) {
      row.video = await end()
      end = null
      copyFileSync('tmp/translation-' + name + '.mp4', join(dir, name + '.mp4'))
    }
    if (!before) {
      const samples = row.layout.samples
      assert(samples.some((r) => r.opacity < 0.75 && r.opacity > 0.15))
      assert(samples.some((r) => r.chars < samples[0].chars / 2))
      assert.equal(new Set(samples.map((r) => [r.left, r.top, r.width].join())).size, 1)
      assert(!samples.some((r) => r.clipped))
      // Leave the original animation sample and film intact. The replay still
      // holds every request after the first, so only saved pairs can appear.
      const frozen = await record()
      const sent = row.requests.length
      const queued = server.queue.length
      assert(queued > 0)
      const link = wait.locator('.pv-preview-link')
      assert((await link.innerText()).includes(t('先读译文', 'Read saved text')))
      await link.click()
      const dialog = p.locator('dialog[open]').filter({ has: p.locator('.pv-preview') })
      await dialog.waitFor()
      assert(await dialog.evaluate((el) => el.matches(':modal') && el.contains(document.activeElement)))
      const picker = dialog.locator('.pv-preview select')
      assert.equal(await picker.getAttribute('aria-label'), t('译文页码', 'Translated page'))
      // Reused headings and footers can make later pages readable on the
      // first reply. Match each saved key to its own original passage.
      const expected = (saved, page) => {
        const rows = []
        for (const [i, { text }] of fixtureText.pages[page - 1].entries()) {
          const key = 'zh-' + page + '-' + i
          if (!Object.hasOwn(saved.items, key)) continue
          const translation = dictionary.get(text)
          assert.equal(saved.sources[key], text)
          assert.equal(saved.items[key], translation)
          const label = t('第 ' + (i + 1) + ' 段', 'Passage ' + (i + 1))
          rows.push([key, label, text, translation === text ? null : translation])
        }
        return rows
      }
      const checkOptions = async (saved) => {
        const pages = fixtureText.pages.map((_, i) => String(i + 1))
        const readable = pages.filter((n) => expected(saved, n).some((row) => row[3]))
        const options = await picker.locator('option').evaluateAll((opts) => opts.map((o) => o.value))
        assert.deepEqual(options, readable)
        return options
      }
      const checkPage = async (saved, page) => {
        assert.equal(await picker.inputValue(), page)
        const pairs = await dialog
          .locator('.pv-preview article')
          .evaluateAll((articles) =>
            articles.map((article) => [
              article.dataset.key,
              article.querySelector('small').textContent,
              article.querySelector('.source').textContent,
              article.querySelector('.translated')?.textContent ?? null,
            ]),
          )
        assert.deepEqual(pairs, expected(saved, page))
        return pairs
      }
      const options = await checkOptions(frozen)
      const pairs = await checkPage(frozen, '1')
      assert(pairs.some(([key, , , text]) => key === 'zh-1-6' && text))
      await capture('preview')
      for (const page of options.slice(1)) {
        await picker.selectOption(page)
        await checkPage(frozen, page)
      }
      const stillWaiting = async () => {
        assert.equal(await p.locator('.pv-translation .pv-sheet, .pv-folio canvas').count(), 0)
        assert.equal(
          await wait.locator('[role=progressbar]').getAttribute('aria-valuenow'),
          row.snapshot.progress,
        )
        assert.equal(await count(), row.saved)
        assert.equal(row.requests.length, sent)
        assert.equal(server.queue.length, queued)
      }
      await stillWaiting()
      await p.keyboard.press('Escape')
      await dialog.waitFor({ state: 'detached' })
      assert(await link.evaluate((el) => el === document.activeElement))
      await stillWaiting()
      row.preview = {
        page: 1,
        passages: pairs.length,
        requests: row.requests.length - sent,
        focusRestored: true,
      }
      await pause()
      await resume()
      await until(() => server.queue.length, 'resume request')
      await pause()
      await capture('paused')
      assert.equal(await leaf.count(), 0)
      assert.equal(await wait.locator('.pv-orbit svg').count(), 0)
      assert.deepEqual(
        await wait
          .locator('.pv-orbit')
          .evaluate((ring) =>
            ['::before', '::after'].map((side) => getComputedStyle(ring, side).animationPlayState),
          ),
        ['paused', 'paused'],
      )
      await click(t('取消翻译', 'Cancel translation'))
      await capture('cancelled')
      assert.equal(await leaf.count(), 0)
      await until(() => server.queue.length === 0, 'aborted requests')
      assert.equal(await count(), row.saved)
      if (width >= 875) {
        server.fail = true
        await resume()
        await wait.locator('.warn').waitFor()
        assert.equal(await leaf.count(), 0)
        await capture('failed')
        server.fail = false
      }
      await p.emulateMedia({ reducedMotion: 'reduce' })
      if (width >= 875) await click(t('重试翻译', 'Retry translation'))
      else await resume()
      await until(() => server.queue.length, 'resume after cancellation')
      row.reducedMotion = await wait.evaluate((node) =>
        node.getAnimations({ subtree: true }).map((a) => a.animationName),
      )
      assert(!row.reducedMotion.some((name) => ['pv-orbit', 'pv-wait-in'].includes(name)))
      await p.emulateMedia({ reducedMotion: 'no-preference' })
      if (width >= 875) {
        const nav = p.locator('.pageNav input')
        await nav.fill('3')
        await nav.press('Enter')
        await ready(3)
        await click(t('词句', 'Words'))
        const query = p.locator('.lens-field textarea')
        await query.fill('comprehension')
        await query.press('Enter')
        await p.locator('.lens-result [data-answer]').first().waitFor()
        await tool('note')
        await p.locator('.editor').first().waitFor()
        await tool('chat')
        await p.locator('.composer textarea').first().waitFor()
        await tool('vision')
        await p.locator('.side').waitFor()
        await tool('translate')
        await paper()
        assert.equal(await leaf.count(), 0)
        await capture('returned')
        await click(t('返回书桌', 'Back to desk'))
        await practice.practiceBook(p).locator('.cover').waitFor()
        server.next()
        row.savedOnDesk = await until(async () => {
          const done = await count()
          return done > row.saved && done
        }, 'background save on desk')
        await until(() => server.queue.length, 'pending while on desk')
        const otherFile = join(home, 'A second paper.pdf')
        const doc = await PDFDocument.create()
        doc.addPage().drawText('A different paper. It must stay local.', { x: 30, y: 650 })
        const bytes = await doc.save()
        writeFileSync(otherFile, bytes)
        const other = digest(bytes)
        await p.locator('input[type=file][accept=".pdf"][multiple]').setInputFiles(otherFile)
        await ready()
        await tool('translate')
        await paper()
        await p.locator('.paper-prep').waitFor()
        assert.equal(await wait.count(), 0)
        server.next()
        row.savedOnOtherPaper = await until(async () => {
          const done = await count()
          return done > row.savedOnDesk && done
        }, 'background save on second paper')
        await until(() => server.queue.length, 'pending while in another reader')
        assert.equal((await api('records', { id: other })).tr, undefined)
        await click(t('返回书桌', 'Back to desk'))
        await practice.practiceBook(p).locator('.cover').click()
        await ready(3)
        await tool('translate')
        await paper()
        await wait.waitFor()
        assert.equal(await leaf.count(), 0)
        assert.equal(
          Number(await wait.locator('[role=progressbar]').getAttribute('data-saved')),
          row.savedOnOtherPaper,
        )
        row.progressOnReturn = await wait.locator('[role=progressbar]').innerText()
        assert.equal(row.progressOnReturn, (await savedPercent()) + '%')
        await capture('continued')
      } else {
        await click('Read original')
        await ready()
        await tool('translate')
        await wait.waitFor()
        assert.equal(await leaf.count(), 0)
        await click('Switch appearance')
        await capture('dark')
      }
      // Read a different, incomplete page while the edition finishes.
      const title = p.locator('.readerTop .paperTitle')
      const nav = p.locator('.pageNav input')
      const heading = await title.textContent()
      assert(heading)
      assert.equal(await nav.inputValue(), width >= 875 ? '3' : '1')
      // The two background saves can now finish both short pages before
      // the table. Keep the original and the incomplete preview distinct.
      const snapshot = await record()
      const anchor =
        width < 875 ? '1' : expected(snapshot, '3').length < fixtureText.pages[2].length ? '2' : '3'
      if ((await nav.inputValue()) !== anchor) {
        await nav.fill(anchor)
        await nav.press('Enter')
        await ready(Number(anchor))
      }
      assert.equal(await nav.inputValue(), anchor)
      await link.click()
      await dialog.waitFor()
      const pending = await record()
      const available = await checkOptions(pending)
      const selected = available.findLast(
        (n) => n !== anchor && expected(pending, n).length < fixtureText.pages[n - 1].length,
      )
      assert(selected)
      await picker.selectOption(selected)
      const pinned = await checkPage(pending, selected)
      assert.equal(await leaf.count(), 0)
      const released = Date.now()
      server.release()
      await p.locator('.pv-translation[data-phase="complete"]').waitFor()
      await leaf.first().waitFor()
      row.finishMs = Date.now() - released
      const done = await record()
      assert.equal(
        await dialog.locator('.pv-preview [role=status]').textContent(),
        t('全文翻译完成', 'Translation complete'),
      )
      await checkOptions(done)
      const updated = await checkPage(done, selected)
      assert(updated.length > pinned.length)
      assert.equal(await title.textContent(), heading)
      assert.equal(await nav.inputValue(), anchor)
      await p.keyboard.press('Escape')
      await dialog.waitFor({ state: 'detached' })
      await exportPDF.waitFor()
      assert.equal(await nav.inputValue(), anchor)
      row.preview.pinned = { selected, anchor, before: pinned.length, after: updated.length }
      for (const [i, page] of fixtureText.pages.entries())
        for (const [j, passage] of page.entries()) {
          const key = 'zh-' + (i + 1) + '-' + j
          assert.equal(done.items[key], passage.translation)
          assert.equal(done.sources[key], passage.text)
        }
      row.count = await count()
      assert.equal(row.count, 71)
      assert.equal(await wait.count(), 0)
      if (width >= 875) {
        const aligned = p.locator('.pv-sheet[data-leaf="' + anchor + '"][data-ready=true]')
        await aligned.waitFor()
        row.offsetDelta = await aligned.evaluate((node) => {
          const left = document.querySelector('.original .page[data-page="' + node.dataset.leaf + '"]')
          return Math.abs(node.getBoundingClientRect().top - left.getBoundingClientRect().top)
        })
        assert(row.offsetDelta < 3)
      }
      row.stages = await p.evaluate(() => window.stages)
      for (const phase of ['preparing', 'translating', 'paused', 'cancelled', 'typesetting', 'complete'])
        assert(
          row.stages.some((s) => s.phase === phase),
          phase,
        )
      await capture('complete')
      const requests = row.requests.length
      await p.reload()
      await practice.practiceBook(p).locator('.cover').click()
      if (width >= 875) await ready(Number(anchor))
      else await p.locator('.page[data-page="1"][data-ready=true]').waitFor({ state: 'attached' })
      await tool('translate')
      await paper()
      await exportPDF.waitFor()
      await leaf.first().waitFor()
      row.reopened = { requests: row.requests.length - requests, wait: await wait.count() }
      assert.deepEqual(row.reopened, { requests: 0, wait: 0 })
      if (width < 875) {
        await click('Close pane')
        await ready()
      }
    }
    assert.deepEqual(errors, [])
    row.pass = true
  } catch (error) {
    row.failure = error.message.slice(0, 200)
    await p.screenshot({ path: join(home, 'translation-issue.png'), scale: 'css' }).catch(() => {})
    console.error(home)
    throw error
  } finally {
    if (end) await end().catch(() => {})
    await app.close()
    server.close()
    save(name, row)
    console.log(name, row.pass, row.saved, row.rightPdfCanvases)
  }
}
if (!process.argv.includes('--small')) await trial(1440, 'zh')
if (!process.argv.includes('--large')) await trial(390, 'en')
