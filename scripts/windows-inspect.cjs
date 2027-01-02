'use strict'
// Cross-build check only. Native execution and Authenticode are separate gates.
const { execFileSync } = require('node:child_process')
const assert = require('node:assert/strict')
const fs = require('node:fs'),
  path = require('node:path')
const { hash } = require('node:crypto')
const { version } = require('../package.json')
const { packageNames } = require('../desktop/news-format.cjs')
const name = packageNames(version)[1]
const file = path.join('release', name)
const read = (name) => hash('sha256', fs.readFileSync(name))
const run = (...args) => execFileSync(process.env.PV_7Z || '7zz', args, { encoding: 'utf8' })
fs.mkdirSync('tmp', { recursive: true })
const dir = fs.mkdtempSync('tmp/nsis-')
try {
  const listing = run('l', file)
  assert(listing.includes('Type = Nsis') && listing.includes('Uninstall PaperViz.exe'))
  run('e', '-o' + dir, file, '$PLUGINSDIR/app-64.7z')
  const bundle = path.join(dir, 'app-64.7z')
  run('t', bundle)
  const files = ['PaperViz.exe', 'resources/app.asar']
  run('x', '-o' + dir, bundle, ...files)
  for (const member of files)
    assert.equal(read(path.join(dir, member)), read(path.join('release/win-unpacked', member)))
  const exe = fs.readFileSync(path.join(dir, files[0]))
  const header = exe.readUInt32LE(0x3c)
  assert.equal(exe.readUInt32LE(header), 0x4550)
  assert.equal(exe.readUInt16LE(header + 4), 0x8664)
  const archive = path.join(dir, files[1])
  const asar = require('@electron/asar')
  assert.equal(JSON.parse(asar.extractFile(archive, 'package.json')).version, version)
  for (const input of [
    'desktop/news.cjs',
    'desktop/main.cjs',
    'desktop/connect/agents.cjs',
    'desktop/connect/companion.cjs',
    'desktop/whats-new.cjs',
    'desktop/news-format.cjs',
    'desktop/setup-defaults.cjs',
    'integrations/paperviz-install/SKILL.md',
    'integrations/paperviz-install/scripts/install-windows.ps1',
    'sample/PaperViz-Guide-zh.pdf',
    'sample/PaperViz-Guide-en.pdf',
  ])
    assert.equal(hash('sha256', asar.extractFile(archive, input)), read(input))
  const report = {
    name,
    checked: new Date().toISOString(),
    passed: true,
    nativeExecution: false,
    format: 'NSIS',
    arch: 'x64',
    installer: read(file),
    asar: read(archive),
  }
  fs.writeFileSync('release/windows-static.json', JSON.stringify(report, null, 2) + '\n')
  console.log(report)
} finally {
  fs.rmSync(dir, { recursive: true, force: true })
}
