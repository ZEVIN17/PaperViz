'use strict'
// A release event can precede the Pages update. Other runs must exercise the
// public website download even while main builds the next candidate.
const fs = require('node:fs')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { catalog, packageNames, releases, repo } = require('../desktop/news-format.cjs')
const { installer } = require('../site/release-assets.cjs')
const { tag } = require('../desktop/version-label.cjs')

function target(release, live, version) {
  if (!release) {
    const current = catalog(live)
    return { version: current.version, ...current.downloads[1] }
  }
  assert(release.draft === false && release.prerelease === false && release.published_at)
  assert.equal(release.tag_name, tag(version))
  const name = packageNames(version)[1]
  const url = releases + '/download/' + tag(version) + '/' + name
  const assets = release.assets.filter((a) => a.name === name)
  assert.equal(assets.length, 1)
  const [asset] = assets
  assert.equal(asset.state, 'uploaded')
  assert.equal(asset.browser_download_url, url)
  assert.match(asset.digest, /^sha256:[a-f0-9]{64}$/)
  return { version, name, url, hash: asset.digest.slice(7) }
}
async function main() {
  const env = process.env
  assert.equal(env.GITHUB_REPOSITORY, repo)
  const event = JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH))
  const release = env.GITHUB_EVENT_NAME === 'release' ? event.release : null
  if (env.GITHUB_EVENT_NAME === 'release') assert(release)
  const entry = target(release, require('../public/catalog.json'), require('../package.json').version)
  fs.mkdirSync('release', { recursive: true })
  const file = 'release/' + entry.name
  execFileSync('curl.exe', [
    '--retry',
    '3',
    '--fail',
    '--silent',
    '--show-error',
    '--location',
    '--proto',
    '=https',
    '--output',
    file,
    entry.url,
  ])
  const result = await installer(file, 'release', '', true)
  assert.equal(result.hash, entry.hash)
  fs.appendFileSync(env.GITHUB_ENV, 'PV_PUBLIC_VERSION=' + entry.version + '\n')
}
if (require.main === module)
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
module.exports = { target }
