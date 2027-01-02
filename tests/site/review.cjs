'use strict'
const sourceOnly = process.argv.includes('--source')
const siteDir = sourceOnly
  ? 'site/.env-qa/source'
  : process.argv.includes('--published')
    ? 'public'
    : 'site/dist'
const { chromium } = require('playwright')
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const crypto = require('node:crypto')
const { once } = require('node:events')
const assert = require('node:assert/strict')
const base = path.resolve(__dirname, '../..'),
  root = path.join(base, siteDir)
const evidence = path.join(base, 'evidence/vzero/site')
const strict = sourceOnly || process.argv.includes('--strict')
const axe = path.join(base, 'site/.env-qa/node_modules/axe-core/axe.min.js')
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'catalog.json'), 'utf8'))
const report = {
  recordedAt: new Date().toISOString(),
  version: catalog.version,
  release: catalog.repo || null,
  missing: catalog.missing,
  errors: [],
  checks: [],
  downloads: [],
  measurements: [],
  accessibility: [],
  tools: [],
}
function response(req, res) {
  const u = new URL(req.url, 'http://localhost')
  if (!u.pathname.startsWith('/papers/')) return res.writeHead(404).end()
  const file = path.resolve(root, u.pathname.slice(8) || 'index.html')
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile())
    return res.writeHead(404).end()
  const type = {
    '.html': 'text/html',
    '.css': 'text/css',
    '.js': 'text/javascript',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.jpg': 'image/jpeg',
    '.pdf': 'application/pdf',
    '.woff2': 'font/woff2',
    '.svg': 'image/svg+xml',
  }[path.extname(file)]
  const size = fs.statSync(file).size
  const headers = {
    'Content-Type': type || 'application/octet-stream',
    'Content-Length': size,
    'Accept-Ranges': 'bytes',
  }
  if (req.method === 'HEAD') return res.writeHead(200, headers).end()
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '')
  const start = range ? Number(range[1]) : 0,
    end = range?.[2] ? Number(range[2]) : size - 1
  if (start > end || end >= size) return res.writeHead(416).end()
  if (range) {
    headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + size
    headers['Content-Length'] = end - start + 1
  }
  res.writeHead(range ? 206 : 200, headers)
  const stream = fs.createReadStream(file, { start, end })
  res.once('close', () => stream.destroy())
  stream.pipe(res)
}
function snapshot() {
  return JSON.parse(
    require('node:child_process').execFileSync(
      'python3',
      ['-B', path.join(base, 'scripts/archive-identity.py'), 'snapshot', root],
      { encoding: 'utf8' },
    ),
  )
}
async function verify() {
  const original = strict && snapshot()
  fs.mkdirSync(evidence, { recursive: true })
  const server = http.createServer(response)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port + '/papers/'
  const executablePath = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
  ].find((p) => fs.existsSync(p))
  let browser
  try {
    browser = await chromium.launch({ headless: true, executablePath })
    report.browser = browser.version()
    for (const d of catalog.downloads.filter(Boolean)) {
      if (catalog.repo) {
        assert.equal(
          d.url,
          'https://github.com/' + catalog.repo + '/releases/download/' + require('../../desktop/version-label.cjs').tag(catalog.version) + '/' + d.name,
        )
      } else {
        const resp = await fetch(url + d.url)
        assert.equal(resp.status, 200)
        const actual = crypto.createHash('sha256')
        for await (const chunk of resp.body) actual.update(chunk)
        assert.equal(actual.digest('hex'), d.hash)
      }
      const source = crypto
        .createHash('sha256')
        .update(fs.readFileSync(path.join(base, 'release', d.name)))
        .digest('hex')
      assert.equal(source, d.hash)
      report.downloads.push({
        file: d.name,
        sha256: source,
        verified: catalog.repo ? 'release candidate on disk' : 'local HTTP download',
      })
    }
    for (const lang of ['zh', 'en'])
      for (const width of [1440, 390, 320, 820, 880]) {
        const p = await browser.newPage({
          viewport: { width, height: width > 840 ? 930 : 844 },
          colorScheme: width === 390 ? 'dark' : 'light',
          reducedMotion: 'reduce',
        })
        p.setDefaultTimeout(7000)
        p.on('pageerror', (e) => report.errors.push(e.message))
        p.on('response', (r) => {
          if (r.status() >= 400) report.errors.push('HTTP ' + r.status() + ' ' + new URL(r.url()).pathname)
        })
        p.on('request', (r) => {
          if (r.url().startsWith('http') && !r.url().startsWith(url))
            report.errors.push('External ' + new URL(r.url()).origin)
        })
        await p.goto(url + (lang === 'zh' ? '' : 'en.html'))
        await p.evaluate(() => document.fonts.ready)
        await p.waitForTimeout(200)
        assert.equal(await p.locator('html').getAttribute('lang'), lang === 'zh' ? 'zh-CN' : 'en')
        const measured = await p.evaluate(() => ({
          width: innerWidth,
          overflow: document.documentElement.scrollWidth - innerWidth,
          firstPaintMs: performance.getEntriesByName('first-contentful-paint')[0]?.startTime,
          loadMs: performance.getEntriesByType('navigation')[0].loadEventEnd,
          initialTransferBytes: performance
            .getEntriesByType('resource')
            .reduce((n, m) => n + m.transferSize, 0),
          mediaOnLoad: performance.getEntriesByType('resource').filter((e) => e.name.endsWith('.mp4'))
            .length,
          desktopTheme: document.documentElement.dataset.theme,
          description: document.querySelector('[name=description]').content.length,
          titles: document.querySelectorAll('h1').length,
          animations: document.getAnimations().length,
        }))
        report.measurements.push({ lang, ...measured })
        assert.equal(measured.overflow, 0, lang + ' overflows ' + width)
        assert.equal(measured.mediaOnLoad, 0)
        assert.equal(measured.animations, 0)
        assert.equal(measured.titles, 1)
        assert(measured.description > 20)
        if (strict) {
          assert.equal(
            await p.locator('.hero-art .scene:not([inert]) [data-shot]').getAttribute('data-shot'),
            'note',
          )
          assert.equal(await p.locator('#desk [data-shot]').getAttribute('data-shot'), 'desk')
          assert.equal(await p.locator('video,[data-film],[data-slide]').count(), 0)
          assert.equal(await p.locator('.hero .actions .secondary').getAttribute('href'), '#guide')
          if (sourceOnly) {
            const baseUrl = 'https://github.com/' + catalog.repo
            const links = await p
              .locator('#download .packages a')
              .evaluateAll((nodes) => nodes.map((a) => a.href))
            assert.deepEqual(links, [
              baseUrl + '/archive/refs/heads/main.zip',
              baseUrl + '/blob/main/docs/DEVELOPMENT.md#' + lang,
            ])
            assert.equal(await p.locator('a[href*="/releases/"]').count(), 0)
            assert.equal(await p.locator('.hero .primary').getAttribute('href'), '#download')
          }
          assert.equal(await p.locator('[role=tab]').count(), 4)
          assert.equal(await p.locator('[data-rotation]').count(), 2)
          assert.equal(
            await p.locator('header .repository').getAttribute('href'),
            'https://github.com/' + (catalog.repo || 'ZEVIN17/PaperViz'),
          )
          assert.deepEqual(await p.locator('main > section').evaluateAll((ss) => ss.map((s) => s.id)), [
            'reader',
            'setup',
            'desk',
            'guide',
            'download',
            'help',
          ])
          assert.equal(await p.locator('.exercise, [href*="SHA256"], [href*="Reading-Gap"]').count(), 0)
          assert.doesNotMatch(
            await p.locator('#download').innerText(),
            /sha-?256|暂未验证|真机|untested|unverified|签名|公证|\b(?:unsigned|signed|signing|signature|notari[zs]\w*)\b/i,
          )
          assert.equal(await p.locator('.scene[inert]').count(), 4)
        }
        if (width === 1440 || width === 390) {
          // A full-page capture extends well past the lazy-loading threshold.
          // Load offscreen images after recording the initial transfer above.
          await p.evaluate(async () => {
            const images = Array.from(document.images)
            for (const img of images) img.loading = 'eager'
            await Promise.all(images.map((img) => img.decode()))
          })
          await p.screenshot({
            path: path.join(evidence, lang + '-' + width + '.jpg'),
            type: 'jpeg',
            quality: 88,
            fullPage: true,
          })
          if (fs.existsSync(axe)) {
            await p.addScriptTag({ path: axe })
            const result = await p.evaluate(async () => {
              const { violations } = await axe.run(document, {
                runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
              })
              return {
                version: axe.version,
                violations: violations.map((v) => ({
                  id: v.id,
                  nodes: v.nodes.map((n) => n.target.join(' ')),
                })),
              }
            })
            report.accessibility.push({ lang, width, ...result })
            if (result.violations.length)
              report.errors.push('WCAG ' + lang + ' ' + width + ' ' + JSON.stringify(result.violations))
          } else if (strict) throw new Error('Missing axe-core test dependency. See docs/site.')
          if (width === 390) {
            await p.locator('#menu').click()
            assert.equal(await p.locator('#menu').getAttribute('aria-expanded'), 'true')
            await p.keyboard.press('Escape')
            assert.equal(await p.locator('#menu').getAttribute('aria-expanded'), 'false')
          }
          for (const shot of await p.locator('[data-shot]:not([inert] *)').all()) {
            await shot.click()
            await p.locator('dialog[open] img').waitFor()
            const real = await p.locator('dialog img').evaluate(async (el) => {
              await el.decode()
              return el.naturalWidth
            })
            assert(real > 700)
            await p.keyboard.press('Escape')
            assert(await shot.evaluate((el) => el === document.activeElement))
          }
          const sources = await p
            .locator('#guide .panels .text-link')
            .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href')))
          assert.deepEqual(
            sources,
            [8, 3, 8, 8].map((n) => 'https://aclanthology.org/N19-1423.pdf#page=' + n),
          )
          for (const [area, keys] of [
            ['#reader', ['note', 'desk', 'vision']],
            ['#setup', ['welcome', 'space', 'agent']],
          ]) {
            const region = p.locator(area)
            const scale = await region.boundingBox()
            for (const i of [1, 2, 0]) {
              await region.locator('[data-pick]').nth(i).click()
              const link = region.locator('.scene:not([inert]) [data-shot]')
              assert.equal(await link.getAttribute('data-shot'), keys[i])
              assert.equal((await region.boundingBox()).height, scale.height)
              await link.click()
              await p.locator('dialog[open] img').evaluate((img) => img.decode())
              await p.keyboard.press('Escape')
              assert(await link.evaluate((el) => document.activeElement === el))
            }
          }
          await p.emulateMedia({ forcedColors: 'active' })
          assert.equal(await p.locator('html').evaluate((el) => el.scrollWidth - innerWidth), 0)
          await p.locator('#step-translate').focus()
          const height = await p.locator('#guide').evaluate((el) => el.offsetHeight)
          for (const key of ['note', 'chat', 'vision', 'translate']) {
            await p.keyboard.press('ArrowRight')
            assert.equal(await p.locator('#step-' + key).getAttribute('aria-selected'), 'true')
            assert.equal(await p.getByRole('tabpanel').count(), 1)
            assert.equal(await p.locator('#guide').evaluate((el) => el.offsetHeight), height)
            if (catalog.catalog[lang].screens[key]) {
              assert.equal(await p.locator('.guide-visual .shot').getAttribute('data-shot'), key)
              await p.locator('.guide-visual img').evaluate((img) => img.decode())
            }
          }
          await p.keyboard.press('ArrowLeft')
          await p.emulateMedia({ forcedColors: 'none' })
          report.tools.push({ lang, width, height, forcedColors: true, sources })
          if (width === 1440) {
            const links = await p
              .locator('a[href]')
              .evaluateAll((nodes) => nodes.map((a) => a.getAttribute('href')))
            for (const href of new Set(links)) {
              if (href.startsWith('#')) assert((await p.locator(href).count()) > 0)
              else if (!href.startsWith('https:'))
                assert.equal((await fetch(url + href.split('#')[0], { method: 'HEAD' })).status, 200)
            }
            const preview = fs.readFileSync(path.join(root, 'share-' + lang + '.png'))
            assert.equal(preview.readUInt32BE(16), 1200)
            assert.equal(preview.readUInt32BE(20), 630)
          }
          await p.locator('summary').first().focus()
          await p.keyboard.press('Enter')
          assert.equal(await p.locator('details[open]').count(), 1)
          const initial = measured.desktopTheme
          await p.locator('#theme').click()
          const changed = await p.locator('html').getAttribute('data-theme')
          assert.notEqual(changed, initial)
          await p.locator('.locale').click()
          assert.equal(await p.locator('html').getAttribute('data-theme'), changed)
          assert.equal(await p.locator('html').getAttribute('lang'), lang === 'zh' ? 'en' : 'zh-CN')
          assert.equal(await p.locator('#step-vision').getAttribute('aria-selected'), 'true')
          report.checks.push(lang + ' @ ' + width + 'px · images, keyboard, theme, locale, SEO metadata')
        }
        await p.close()
      }
    if (strict) {
      assert.deepEqual(snapshot(), original, 'The website changed during browser review')
      report.files = original
      assert.deepEqual(report.missing, [])
      assert(!Object.keys(original).some((k) => /\.(mp4|srt|vtt)$/i.test(k)))
      assert.equal(report.downloads.length, sourceOnly ? 0 : 2)
      assert.equal(report.tools.length, 4)
    }
  } finally {
    await browser?.close()
    server.close()
    server.closeAllConnections()
  }
}
verify()
  .catch((e) => {
    console.error(e)
    report.errors.push(e.message.split('\n')[0])
  })
  .finally(() => {
    report.passed =
      !report.errors.length &&
      !report.missing.length &&
      report.downloads.length === (sourceOnly ? 0 : 2) &&
      report.accessibility.length === 4 &&
      report.tools.length === 4
    fs.writeFileSync(path.join(evidence, 'report.json'), JSON.stringify(report, null, 2) + '\n')
    console.log(
      JSON.stringify({
        passed: report.passed,
        measurements: report.measurements.length,
        errors: report.errors,
        missing: report.missing,
      }),
    )
    if (report.errors.length || (strict && !report.passed)) process.exitCode = 1
  })
