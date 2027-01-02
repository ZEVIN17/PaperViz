'use strict'
const sourceOnly = process.argv.includes('--source')
const siteDir = sourceOnly
  ? 'site/.env-qa/source'
  : process.argv.includes('--published')
    ? 'public'
    : 'site/dist'
// No remote access. Exercise release URL binding without registering or publishing anything.
const assert = require('node:assert/strict')
const { verifyScreen } = require('../../site/installed-screen.cjs')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { render } = require('../../site/page.cjs')
const base = path.resolve(__dirname, '../..')
const catalog = JSON.parse(fs.readFileSync(path.join(base, siteDir, 'catalog.json'), 'utf8'))
const version = require('../../package.json').version
assert.deepEqual(catalog.highlights, require('../../desktop/news-format.cjs').releaseGuide(version).update)
const repo = 'example/paperviz'
const prefix = 'https://example.invalid/papers/'
const receipt = require('../../evidence/vzero/showcase/capture.json')
const sum = (data) => crypto.createHash('sha256').update(data).digest('hex')
const report = {
  recordedAt: new Date().toISOString(),
  version,
  simulatedBinding: true,
  externalCalls: 0,
  asar: receipt.asar,
  assets: {},
}
for (const lang of ['zh', 'en']) {
  const edition = catalog.catalog[lang]
  const downloads = catalog.downloads.map((d) => ({
    ...d,
    url: 'https://github.com/' + repo + '/releases/download/' + require('../../desktop/version-label.cjs').tag(version) + '/' + d.name,
  }))
  const html = render({ lang, version, repo, prefix, downloads, sourceOnly, ...edition })
  assert(html.includes('href="https://github.com/' + repo + '"'))
  assert(html.includes('href="https://github.com/' + repo + '/issues/new/choose"'))
  assert(html.includes('content="' + prefix + 'share-' + lang + '.png"'))
  assert(!html.includes('noindex'))
  for (const d of downloads) assert(html.includes('href="' + d.url + '"'))
  const files = ['welcome', 'space', 'agent', 'desk', 'note', 'translate', 'chat', 'vision']
  assert.equal(Object.keys(edition.screens).length, files.length)
  for (const kind of files) {
    const file = lang + '-' + kind + '.png'
    assert.equal(edition.screens[kind], 'screens/' + file)
    assert(html.includes('data-shot="' + kind + '"'))
    const source = fs.readFileSync(path.join(base, 'evidence/vzero/showcase', file))
    const published = fs.readFileSync(path.join(base, siteDir, 'screens', file))
    verifyScreen(receipt, version, file, source)
    assert(source.equals(published), 'Outdated screenshot: ' + file)
    report.assets[file] = sum(published)
  }
  assert(!/\.mp4|data-film|data-slide|PPTX|Paper talk/i.test(html))
}
report.passed = true
const evidence = path.join(base, 'evidence/vzero/site')
fs.mkdirSync(evidence, { recursive: true })
fs.writeFileSync(path.join(evidence, 'release.json'), JSON.stringify(report, null, 2) + '\n')
console.log(
  'Verified 16 installed app screenshots against the site and capture receipt. Both language editions bind to the selected project without network access.',
)
