'use strict'
// No publication, paid API calls or model turns. The default invocation only prints the plan.
// --metadata also reads the local Codex sign-in, menu and usage windows.
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const assert = require('node:assert/strict')
const root = path.resolve(__dirname, '../..')
const dest = path.join(root, 'docs/connect')
const version = require('../../package.json').version
const run = process.argv.includes('--installed')
const resume = process.argv.includes('--resume')
const metadata = process.argv.includes('--metadata')
const verify = process.argv.includes('--verify-only')
const read = (f) => JSON.parse(fs.readFileSync(path.join(dest, f + '.json'), 'utf8'))
const finger = (data) => createHash('sha256').update(data).digest('hex')
const hash = (file) => finger(fs.readFileSync(file))
const tests = [
  ['installed-review', 'review', [], (r) => r.passed === true && r.checks.length >= 7],
  [
    'button-states',
    'installed-button-states',
    ['--installed'],
    (r) =>
      r.passed === true &&
      r.runs.length === 2 &&
      r.runs.every((x) => x.actions.length >= 48 && x.keyboard.length >= 2),
  ],
  [
    'toolbar-review',
    'installed-toolbar',
    ['--installed'],
    (r) =>
      r.passed === true &&
      r.runs.length === 2 &&
      r.runs.every((x) => x.checks.length >= 15 && x.popovers.length === 3),
  ],
  [
    'accessibility',
    'installed-accessibility',
    ['--installed'],
    (r) => r.passed === true && r.checks.length === 34 && r.keyboard.length === 2,
  ],
  [
    'contrast',
    'installed-contrast',
    ['--installed'],
    (r) =>
      r.passed === true &&
      r.samples > 0 &&
      r.points >= r.samples &&
      r.checks.length === 34 &&
      JSON.stringify(read('contrast')) === JSON.stringify(r),
  ],
  [
    'interrupt-stress',
    'installed-interrupt-stress',
    ['--installed'],
    (r) => r.passed === true && r.attempts === 120 && r.closedOnServer === 120 && r.terminalEvents === 120,
  ],
  [
    'codex-mcp',
    'installed-codex-mcp',
    ['--installed'],
    (r) => r.passed === true && r.modelTurns === 0 && r.calls.length >= 5,
  ],
  [
    'obsidian-live',
    'obsidian-incoming',
    ['--incoming'],
    (r) =>
      r.incoming === true &&
      r.outgoing === null &&
      r.outboundAdapter?.onlyExpectedNote === true &&
      r.incremental?.externalEditPreserved === true,
  ],
  [
    'agent-ui',
    'installed-agent-ui',
    ['--installed', ...(metadata ? ['--chatgpt'] : [])],
    (r) =>
      r.passed === true &&
      r.runs.length === 2 &&
      r.runs.every((x) => x.steps.length >= 6) &&
      (!metadata || r.runs[0].codex?.visible > 0),
  ],
  [
    'figure-source',
    'installed-figure-source',
    ['--installed'],
    (r) => r.passed === true && r.cases.length >= 9,
  ],
  [
    'folio-evidence',
    'installed-folio-evidence',
    ['--installed'],
    (r) => r.passed === true && r.checks.length >= 7,
  ],
  [
    'chat-recovery',
    'installed-chat-recovery',
    ['--installed'],
    (r) => r.passed === true && r.checks.length >= 7,
  ],
  [
    'passages-review',
    'installed-passages',
    ['--installed'],
    (r) => r.passed === true && r.runs.every((x) => x.keyboard.length >= 14),
  ],
  ...(metadata
    ? [
        [
          'usage',
          'installed-usage',
          ['--installed', '--chatgpt'],
          (r) => r.revoked && r.status === 'Usage updated' && r.windows > 0,
        ],
      ]
    : []),
]
if (!run && !verify) {
  for (const [name, , args] of tests)
    console.log(['node', 'tests/connect/' + name + '.cjs', ...args].join(' '))
  process.exit(0)
}
const image = path.join(root, 'release', 'PaperViz-' + version + '-mac-arm64.dmg')
const reference =
  process.argv.find((x) => x.startsWith('--reference-app='))?.slice('--reference-app='.length) ||
  'release/mac-arm64/PaperViz.app'
const archive = path.resolve(root, reference, 'Contents/Resources/app.asar')
const asar = hash(archive)
const dmg = hash(image)
const expected = path.join(root, 'release/mac-arm64/PaperViz.app/Contents/Resources/app.asar')
if (fs.existsSync(expected)) assert.equal(hash(expected), asar, 'Staged app differs from release directory')
const { extractFile } = require('@electron/asar')
const source = Object.fromEntries(
  fs
    .readdirSync(path.join(root, 'desktop/connect'))
    .filter((f) => f.endsWith('.cjs'))
    .map((f) => {
      const inside = 'desktop/connect/' + f
      const packaged = finger(extractFile(archive, inside))
      assert.equal(hash(path.join(root, inside)), packaged, inside + ' changed after packaging')
      return [inside, packaged]
    }),
)
const report = {
  recordedAt: new Date().toISOString(),
  version,
  dmg,
  asar,
  source,
  modelTurns: 0,
  checks: [],
  passed: false,
}
function record() {
  if (!verify)
    fs.writeFileSync(path.join(dest, 'installed-suite.json'), JSON.stringify(report, null, 2) + '\n')
}
let failed = 0
for (const [name, file, args, criteria] of tests) {
  const target = path.join(dest, file + '.json')
  const valid = () => {
    try {
      const result = read(file)
      return result.dmg === dmg && criteria(result)
    } catch {
      return false
    }
  }
  const existing = valid()
  const execute = !verify && (!resume || !existing)
  console.log(execute ? 'Run' : 'Check', name)
  let status = 0
  if (execute) {
    if (fs.existsSync(target) && !existing) {
      const previous = path.join(dest, file + '-first.json')
      if (!fs.existsSync(previous)) fs.copyFileSync(target, previous)
    }
    const result = spawnSync(process.execPath, [path.join(__dirname, name + '.cjs'), ...args], {
      env: { ...process.env, PV_EXPECTED_ASAR: asar },
      cwd: root,
      stdio: 'inherit',
    })
    status = result.status ?? 1
  }
  const passed = !status && valid()
  if (!passed) failed++
  report.checks.push({
    script: name,
    file: file + '.json',
    passed,
    sha256: fs.existsSync(target) ? hash(target) : null,
  })
  record()
}
assert.equal(hash(image), dmg, 'DMG changed during verification')
assert.equal(hash(archive), asar, 'Staged app changed during verification')
report.passed = failed === 0
record()
console.log({ checks: report.checks.length, failed })
if (failed) process.exitCode = 1
