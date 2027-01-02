'use strict'
// A local preview and a publication use the same allowlist. No crawler, account,
// production URL or remote resource is required to build the local edition.
const fs = require('node:fs')
const path = require('node:path')
const { chromium } = require('playwright')
const { pathToFileURL } = require('node:url')
const { verifyScreen, showcase } = require('./installed-screen.cjs')
const format = require('../desktop/news-format.cjs')
const news = format.notices(require('./news.json'))
const { render } = require('./page.cjs')
const { feedback } = require('./reading.cjs')
const { binding, packageNames, installer } = require('./release-assets.cjs')
const root = path.resolve(__dirname, '..')
const preview = process.argv.includes('--preview')
const sourceOnly = process.argv.includes('--source')
const published = process.argv.includes('--published')
if (sourceOnly && (published || preview || process.argv.includes('--strict')))
  throw Error('Use --source by itself. Installer builds use --strict.')
if (published && preview) throw Error('Choose either --published or --preview.')
const destination = published
  ? path.join(root, 'public')
  : sourceOnly
    ? path.join(__dirname, '.env-qa/source')
    : path.join(__dirname, preview ? '.env-qa/preview' : 'dist')
const version = require('../package.json').version
const highlights = format.releaseGuide(version).update
const { repo, prefix } = binding(
  (published || sourceOnly) && !process.env.PV_SITE && !process.env.PV_REPO
    ? { PV_REPO: 'ZEVIN17/PaperViz', PV_SITE: 'https://zevin17.github.io/PaperViz/' }
    : process.env,
)
const strict = process.argv.includes('--strict') || !!repo
const releaseBase = repo
  ? 'https://github.com/' +
    repo +
    '/releases/download/' +
    require('../desktop/version-label.cjs').tag(version) +
    '/'
  : ''
const missing = []
function check(file) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false })
  if (stat && !stat.isFile()) throw Error('Expected a regular file: ' + path.relative(root, file))
  if (stat?.size) return true
  missing.push(path.relative(root, file))
  return false
}

async function build(out) {
  const write = (file, data) => fs.writeFileSync(path.join(out, file), data)
  function copy(file, to) {
    if (!fs.lstatSync(file).isFile()) throw Error('Expected a regular file: ' + path.relative(root, file))
    fs.copyFileSync(file, path.join(out, to), fs.constants.COPYFILE_FICLONE)
    return to
  }
  for (const sub of ['screens', 'downloads', 'fonts']) fs.mkdirSync(path.join(out, sub))
  for (const file of ['screen.css', 'desk.js', 'specimen.svg', 'github.svg', 'octicons.txt'])
    copy(path.join(__dirname, file), file)
  copy(path.join(root, 'build/mark.svg'), 'mark.svg')
  copy(path.join(root, 'LICENSE'), 'LICENSE.txt')
  copy(path.join(root, 'desktop/lexicon-data/NOTICE.txt'), 'dictionary-notice.txt')
  const fonts = path.join(root, 'node_modules/@fontsource-variable')
  for (const name of ['inter', 'newsreader', 'noto-sans-sc', 'noto-serif-sc']) {
    copy(path.join(fonts, name, 'LICENSE'), 'fonts/' + name + '.txt')
    const src = name.startsWith('noto')
      ? path.join(__dirname, 'fonts', name + '.woff2')
      : path.join(fonts, name, 'files/' + name + '-latin-wght-normal.woff2')
    copy(src, 'fonts/' + name + '.woff2')
  }
  copy(path.join(root, 'node_modules/lxgw-wenkai-webfont/OFL.txt'), 'fonts/wenkai.txt')
  for (const name of ['wenkai', 'locale'])
    copy(path.join(__dirname, 'fonts/' + name + '.woff2'), 'fonts/' + name + '.woff2')

  const downloads = []
  for (const name of sourceOnly ? [] : packageNames(version)) {
    const file = path.join(root, 'release', name)
    downloads.push(check(file) ? await installer(file, out, releaseBase) : null)
  }
  if (published) {
    const candidate = format.catalog({ version, repo, prefix, downloads, missing, news, highlights })
    const prior = format.catalog(require('../public/catalog.json'))
    if (
      format.compare(version, prior.version) < 0 ||
      news.revision < prior.news.revision ||
      (news.revision === prior.news.revision &&
        JSON.stringify(news.items) !== JSON.stringify(prior.news.items))
    )
      throw Error('Refusing to roll back the public catalog')
    await require('../scripts/release-check.cjs').published(candidate.downloads)
  }
  const sourceRoot = path.join(root, 'evidence/vzero/showcase')
  let receipt
  if (strict) {
    const file = path.join(sourceRoot, 'capture.json')
    if (check(file)) receipt = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (missing.length) throw Error('Missing: ' + missing.join(', '))
  }
  const catalog = {}
  for (const lang of ['zh', 'en']) {
    const guide = 'PaperViz-Guide-' + lang + '.pdf'
    copy(path.join(root, 'sample', guide), guide)
    if (!repo)
      write(
        'PaperViz-feedback-' + lang + '.txt',
        feedback(lang, require('../desktop/version-label.cjs')(version)),
      )
    const screens = {}
    for (const key of showcase) {
      const file = lang + '-' + key + '.png'
      const source = path.join(sourceRoot, file)
      if (check(source)) {
        screens[key] = copy(source, 'screens/' + file)
        if (strict) verifyScreen(receipt, version, file, fs.readFileSync(path.join(out, screens[key])))
      }
    }
    catalog[lang] = { guide, screens, sizes: {} }
  }
  if (missing.length) {
    if (strict) throw Error('Missing: ' + missing.join(', '))
    console.warn('Missing: ' + missing.join(', '))
  }
  if (repo) {
    write('.nojekyll', '')
    write('robots.txt', 'User-agent: *\nAllow: /\nSitemap: ' + prefix + 'sitemap.xml\n')
  }
  if (prefix) {
    write(
      'sitemap.xml',
      `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${prefix}</loc></url><url><loc>${prefix}en.html</loc></url></urlset>`,
    )
  }
  const executablePath = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
  ].find((p) => fs.existsSync(p))
  const browser = await chromium.launch({ headless: true, executablePath })
  try {
    const page = await browser.newPage({
      viewport: { width: 1200, height: 630 },
      reducedMotion: 'reduce',
      colorScheme: 'light',
      offline: true,
    })
    const url = (file) => pathToFileURL(path.join(out, file)).href
    for (const [lang, edition] of Object.entries(catalog)) {
      for (const [key, file] of Object.entries(edition.screens)) {
        const png = fs.readFileSync(path.join(out, file)).toString('base64')
        const { width, height, previews } = await page.evaluate(async (data) => {
          const image = new Image()
          image.src = 'data:image/png;base64,' + data
          await image.decode()
          const width = image.naturalWidth,
            height = image.naturalHeight
          const canvas = document.createElement('canvas')
          const previews = {}
          for (const size of width > 960 ? [720, width] : [width]) {
            canvas.width = size
            canvas.height = Math.round((height * size) / width)
            const ctx = canvas.getContext('2d')
            ctx.imageSmoothingQuality = 'high'
            ctx.drawImage(image, 0, 0, size, canvas.height)
            previews[size === width ? '.webp' : '-720.webp'] = canvas
              .toDataURL('image/webp', 0.95)
              .split(',')[1]
          }
          return { width, height, previews }
        }, png)
        if (strict && (width !== 1440 || height !== 869))
          throw Error('Unexpected installed-app screen dimensions for ' + file)
        edition.sizes[key] = { width, height }
        for (const [ext, data] of Object.entries(previews))
          write(file.replace('.png', ext), Buffer.from(data, 'base64'))
      }
      const html = lang === 'zh' ? 'index.html' : 'en.html'
      // Inline the small feedback template to support offline saving.
      const attachments = {}
      if (!repo) {
        const name = 'PaperViz-feedback-' + lang + '.txt'
        attachments[name] = fs.readFileSync(path.join(out, name)).toString('base64')
      }
      write(
        html,
        render({
          lang,
          repo,
          prefix,
          version,
          downloads,
          sourceOnly,
          ...edition,
          attachments,
        }),
      )
      await page.goto(url(html))
      await page.evaluate(async () => {
        document.documentElement.classList.add('social')
        // Re-sample the original PNG once for the published card.
        document.querySelector('.hero-art .scene:first-of-type source')?.remove()
        await new Promise((resolve) => requestAnimationFrame(resolve))
        await Promise.all([
          document.fonts.ready,
          document.querySelector('.hero-art img:not(.specimen)')?.decode(),
        ])
      })
      await page.screenshot({ path: path.join(out, 'share-' + lang + '.png') })
    }
  } finally {
    await browser.close()
  }
  const manifest = JSON.stringify(
    { version, repo, prefix, downloads, catalog, missing, news, highlights },
    null,
    2,
  )
  if (Buffer.byteLength(manifest) > 65536) throw Error('Catalog too large')
  write('catalog.json', manifest)
}

async function main() {
  // A failed strict build must not erase the most recent working preview.
  const parent = path.dirname(destination)
  fs.mkdirSync(parent, { recursive: true })
  const stage = fs.mkdtempSync(path.join(parent, '.env-site-'))
  const previous = stage + '-previous'
  try {
    await build(stage)
    if (fs.existsSync(destination)) {
      if (
        !fs.lstatSync(destination).isDirectory() ||
        !fs.existsSync(path.join(destination, 'catalog.json'))
      )
        throw Error('Refusing to replace an unrecognized output directory.')
      fs.renameSync(destination, previous)
    }
    try {
      fs.renameSync(stage, destination)
    } catch (error) {
      if (fs.existsSync(previous)) fs.renameSync(previous, destination)
      throw error
    }
    fs.rmSync(previous, { recursive: true, force: true })
    console.log(
      'PaperViz ' + version + ' · ' + path.relative(root, destination) + ' · ' + (repo || 'local build'),
    )
  } finally {
    fs.rmSync(stage, { recursive: true, force: true })
  }
}
main().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
