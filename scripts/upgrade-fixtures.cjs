'use strict'
// CI-only. Use pinned, public release payloads in a disposable runner.
// Never install an older build over a user's installed app or profile.
const { execFileSync } = require('node:child_process')
const { hash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { packageNames, releases } = require('../desktop/news-format.cjs')
const { tag } = require('../desktop/version-label.cjs')
const assert = require('node:assert/strict')
const fixtures = {
  '0.5.0': [
    'cfc85573008f17223d803f26932c988550bb912570244f55199bd603a27047ea',
    '746bad22ed408b0cd4095b4eaadc49540795d47f814ecc5efbc945fb0e5c3a8b',
  ],
  '0.6.0': [
    'ccbe0ab61f0dbeeeb1a99a748d1e4846a517f6d156ed12046ac0ce21736c7cbf',
    'f605a3f8300c6c85ae13e3b2d69bd7dcb6af15bcd855708b20228b9f956ac13c',
  ],
}
function verify(file, version, index) {
  assert.equal(path.basename(file), packageNames(version)[index])
  assert.equal(hash('sha256', fs.readFileSync(file)), fixtures[version][index])
}
if (require.main === module) {
  const env = process.env,
    win = process.platform === 'win32'
  assert.equal(env.RUNNER_ENVIRONMENT, 'github-hosted')
  assert(win || process.platform === 'darwin')
  for (const version of Object.keys(fixtures)) {
    const index = win ? 1 : 0
    const name = packageNames(version)[index]
    const dest = fs.mkdtempSync(path.join(env.RUNNER_TEMP, 'pv-older-'))
    const file = path.join(dest, name)
    const url = releases + '/download/' + tag(version) + '/' + name
    execFileSync(win ? 'curl.exe' : 'curl', [
      '--fail',
      '--retry',
      '3',
      '--location',
      '--proto',
      '=https',
      '--output',
      file,
      url,
    ])
    verify(file, version, index)
    if (win) {
      execFileSync('7z', ['e', '-o' + dest, file, '$PLUGINSDIR/app-64.7z'])
      execFileSync('7z', ['x', '-o' + dest, path.join(dest, 'app-64.7z')])
    } else {
      execFileSync('bash', ['scripts/install-test.sh', file, dest])
    }
    const binary = path.join(dest, win ? 'PaperViz.exe' : 'PaperViz.app/Contents/MacOS/PaperViz')
    assert(fs.statSync(binary).isFile())
    const code = version.split('.').slice(0, 2).join('')
    fs.appendFileSync(env.GITHUB_ENV, 'PV_PREVIOUS_' + code + '=' + binary + '\n')
  }
}
module.exports = { verify, fixtures }
