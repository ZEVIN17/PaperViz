'use strict'
const fs = require('node:fs')
const assert = require('node:assert/strict')
const { load } = require('js-yaml')
const { version } = require('../package.json')
const lock = require('../package-lock.json')
const { packageNames, catalog, repo } = require('../desktop/news-format.cjs')
const { installer } = require('../site/release-assets.cjs')
const config = load(fs.readFileSync('electron-builder.yml', 'utf8'))
const names = packageNames(version)
const label = require('../desktop/version-label.cjs')
function check() {
  assert.equal(version, lock.version)
  assert.equal(version, lock.packages[''].version)
  assert.equal(config.appId, 'org.paperviz.community')
  assert(config.protocols.some((p) => p.schemes.includes('paperviz')))
  assert.equal(config.nsis.deleteAppDataOnUninstall, false)
  for (const [i, os] of ['mac', 'win'].entries())
    assert.equal(
      config[os].artifactName
        .replace('${env.PV_EDITION}', label(version))
        .replace('${ext}', i ? 'exe' : 'dmg'),
      names[i],
    )
  const live = catalog(require('../public/catalog.json'))
  for (const file of ['README.md', 'README.zh-CN.md', 'docs/GUIDE.md', 'docs/GUIDE.zh-CN.md']) {
    const body = fs.readFileSync(file, 'utf8')
    assert(body.includes(label(version)), file)
    for (const url of body.match(
      /https:\/\/github.com\/ZEVIN17\/PaperViz\/releases\/download\/[^)"\s]+/g,
    ) || [])
      assert(
        live.downloads.some((d) => d.url === url),
        'Unexpected download in ' + file,
      )
  }
  console.log('Candidate', version, '· Published', live.version)
}
async function sums() {
  const rows = []
  for (const name of names) {
    const { hash } = await installer('release/' + name, 'release', '', true)
    rows.push(hash + '  ' + name)
  }
  fs.writeFileSync('release/SHA256SUMS.txt', rows.join('\n') + '\n')
  console.log(rows.join('\n'))
}
// Before changing the public directory, check the stable GitHub release and
// the digests provided by GitHub for the very same locally verified binaries.
async function published(downloads, get = fetch) {
  const response = await get('https://api.github.com/repos/' + repo + '/releases/latest', {
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
  assert.equal(response.status, 200, 'Cannot confirm a published release')
  const release = await response.json()
  assert(
    release.draft === false &&
      release.prerelease === false &&
      release.tag_name === label.tag(version) &&
      release.published_at,
    'Not the latest public release',
  )
  const sums = names
    .map((name) => downloads.find((item) => item.name === name)?.hash + '  ' + name + '\n')
    .join('')
  const receipt = release.assets.filter((a) => a.name === 'SHA256SUMS.txt')
  assert(
    receipt.length === 1 &&
      receipt[0].state === 'uploaded' &&
      receipt[0].digest === 'sha256:' + require('node:crypto').hash('sha256', sums) &&
      receipt[0].browser_download_url ===
        'https://github.com/' + repo + '/releases/download/' + release.tag_name + '/SHA256SUMS.txt',
    'Missing or mismatched public SHA256SUMS.txt',
  )
  for (const name of names) {
    const match = release.assets.filter((a) => a.name === name)
    const local = downloads.find((d) => d.name === name)
    assert(
      match.length === 1 &&
        match[0].state === 'uploaded' &&
        match[0].digest === 'sha256:' + local.hash &&
        match[0].browser_download_url === local.url,
      'Public asset mismatch · ' + name,
    )
  }
}
if (require.main === module) {
  check()
  if (process.argv.includes('--sums'))
    sums().catch((e) => {
      console.error(e.message)
      process.exitCode = 1
    })
}
module.exports = { published, check }
