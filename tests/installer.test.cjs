'use strict'
const test = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { spawnSync } = require('node:child_process')
const assert = require('node:assert/strict')
const files = require('../desktop/news-format.cjs').packageNames('1.0.0')
const root = 'https://github.com/ZEVIN17/PaperViz/releases/download/v1.0/'
function data() {
  return {
    tag_name: 'v1.0',
    draft: false,
    prerelease: false,
    assets: [...files, 'SHA256SUMS.txt'].map((name) => ({
      name,
      state: 'uploaded',
      browser_download_url: root + name,
      digest: 'sha256:' + 'a'.repeat(64),
    })),
  }
}
function runRelease(t, platform, program, args) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pv download-'))
  t.after(() => fs.rmSync(folder, { force: true, recursive: true, maxRetries: 5 }))
  const meta = path.join(folder, 'latest.json')
  const cases = [
    (r) => (r.draft = true),
    (r) => (r.prerelease = true),
    (r) => (r.tag_name = 'v0.6.0'),
    (r) => (r.tag_name = 'v1.0/../../1'),
    (r) => r.assets.pop(),
    (r, a) => (a.digest = 'sha256:' + 'x'.repeat(64)),
    (r, a) => (a.browser_download_url = 'https://example.invalid/' + a.name),
    (r, a) => r.assets.push(a),
    (r, a) => (a.state = 'incomplete'),
  ]
  const run = (input) => {
    fs.writeFileSync(meta, JSON.stringify(input))
    return spawnSync(program, args, {
      // A metadata check never reads stdin. Do not leave a pipe open to Windows PowerShell.
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 15000,
      encoding: 'utf8',
      env: { ...process.env, PV_META: meta, PV_HOME: folder, POWERSHELL_TELEMETRY_OPTOUT: '1', HOME: folder },
    })
  }
  const invalid = cases.map((modify) => {
    const release = data()
    modify(release, release.assets[platform])
    return release
  })
  // Use one native PowerShell session for every case. A launch error or timeout
  // must never count as a successful rejection of invalid release metadata.
  const good = run(platform ? [data(), ...invalid] : data())
  assert.equal(good.status, 0, good.error?.message || good.stderr)
  if (platform) {
    const [plan, ...rejections] = good.stdout.trim().split(/\r?\n/)
    assert.equal(plan, '1.0.0 ' + files[platform])
    assert.deepEqual(rejections, cases.map(() => 'rejected'))
    return
  }
  assert(good.stdout.includes(files[platform]))
  assert(good.stdout.includes('1.0.0'))
  for (const [i, release] of invalid.entries()) {
    const result = run(release)
    assert.ifError(result.error)
    assert(result.status > 0, cases[i].toString())
  }
}
if (process.platform === 'darwin')
  test('macOS installer accepts only published matching GitHub metadata', (t) =>
    runRelease(t, 0, '/bin/bash', [
      '-c',
      'source integrations/paperviz-install/scripts/install-mac.sh; meta="$PV_META"; check_release; echo "$version $name"',
    ]))
if (process.platform === 'win32' || process.env.PV_TEST_PWSH)
  test('PowerShell installer accepts only published matching GitHub metadata', (t) =>
    runRelease(t, 1, process.env.PV_TEST_PWSH || 'powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-File',
      path.join(__dirname, 'installer-metadata.ps1'),
    ]))
