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
  const run = (modify) => {
    const release = data()
    modify?.(release, release.assets[platform])
    fs.writeFileSync(meta, JSON.stringify(release))
    return spawnSync(program, args, {
      timeout: 15000,
      encoding: 'utf8',
      env: { ...process.env, PV_META: meta, POWERSHELL_TELEMETRY_OPTOUT: '1', HOME: folder },
    })
  }
  const good = run()
  assert.equal(good.status, 0, good.error?.message || good.stderr)
  assert(good.stdout.includes(files[platform]))
  assert(good.stdout.includes('1.0.0'))
  for (const change of [
    (r) => (r.draft = true),
    (r) => (r.prerelease = true),
    (r) => (r.tag_name = 'v0.6.0'),
    (r) => (r.tag_name = 'v1.0/../../1'),
    (r) => r.assets.pop(),
    (r, a) => (a.digest = 'sha256:' + 'x'.repeat(64)),
    (r, a) => (a.browser_download_url = 'https://example.invalid/' + a.name),
    (r, a) => r.assets.push(a),
    (r, a) => (a.state = 'incomplete'),
  ]) {
    const result = run(change)
    assert(result.status > 0, change.toString())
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
      '-Command',
      '. ./integrations/paperviz-install/scripts/install-windows.ps1; $plan=Get-PaperVizRelease (Get-Content $env:PV_META -Raw | ConvertFrom-Json); Write-Output $plan.Version $plan.Name',
    ]))
