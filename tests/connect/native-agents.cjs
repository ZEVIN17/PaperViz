'use strict'
// Explicit, metadata-only smoke tests. Each third-party CLI gets its own empty profile.
// Never issue a prompt, sign in, provision an account, or persist a token.
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { findAgent } = require('../../desktop/connect/detect.cjs')
const { runAgent } = require('../../desktop/connect/agents.cjs')
const { createCodex } = require('../../desktop/connect/codex.cjs')
const root = path.resolve(__dirname, '../..')
const fixtures = path.join(root, 'tmp/agent-fixtures')
const report = { recordedAt: new Date().toISOString(), stage: 'metadata only', adapters: [] }
async function check(kind, work) {
  const home = fs.mkdtempSync(path.join(work, 'profile-'))
  const cwd = path.join(home, 'project')
  fs.mkdirSync(cwd)
  if (kind === 'codex') {
    const codex = createCodex({ cwd })
    try {
      assert.equal(await codex.test(), 'chatgpt', 'Live check requires ChatGPT, no API key.')
      const menu = await codex.models()
      assert(menu.items.length)
      assert(menu.items.every((m) => Array.isArray(m.effort)))
      return {
        kind,
        version: execFileSync(findAgent('codex'), ['--version'], { encoding: 'utf8' }).trim(),
        via: 'App Server',
        authenticated: menu.identity === 'chatgpt',
        count: menu.items.length,
        limits: menu.limits.length,
        supportsImages: menu.items.filter((m) => m.vision).length,
        reasoning: menu.items.filter((m) => m.effort.length).length,
      }
    } finally {
      codex.disconnect()
    }
  }
  const fixtureBin = path.join(fixtures, 'bin')
  process.env.PATH = [fixtureBin, '/usr/bin', '/bin'].join(path.delimiter)
  const bin = path.join(fixtureBin, kind)
  assert.equal(
    findAgent(kind),
    bin,
    'Test skipped because a system command takes precedence over the fixture.',
  )
  const env = {
    HOME: home,
    CFFIXED_USER_HOME: home,
    XDG_CONFIG_HOME: home + '/config',
    XDG_DATA_HOME: home + '/data',
    XDG_CACHE_HOME: home + '/cache',
    DSH_HOME: home + '/dsh',
    CLAUDE_CONFIG_DIR: home + '/.claude',
    CLAUDE_CODE_SIMPLE: '1',
    OPENCODE_DISABLE_AUTOUPDATE: '1',
    OPENCODE_DISABLE_DEFAULT_PLUGINS: '1',
    OPENCODE_DISABLE_MODELS_FETCH: '1',
    OPENCODE_DISABLE_EXTERNAL_SKILLS: '1',
    OPENCODE_DISABLE_SHARE: '1',
  }
  const version = execFileSync(bin, ['--version'], {
    env: { ...env, PATH: process.env.PATH },
    cwd,
    timeout: 12000,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  })
    .trim()
    .match(/\d+\.\d+\.\d+(?:-rc\.\d+)?/)?.[0]
  const menu = await runAgent(kind, cwd, { signal: AbortSignal.timeout(22000) }, env)
  assert.equal(menu.verified, false, 'Empty test profile must not be reported as signed in')
  assert(menu.items.every((m) => typeof m.id === 'string' && Array.isArray(m.effort)))
  if (kind !== 'opencode') assert(menu.items.length)
  return {
    kind,
    version,
    via: menu.identity,
    verified: menu.verified,
    count: menu.items.length,
    acceptsImages: menu.acceptsImages,
    images: typeof menu.vision === 'boolean' ? menu.vision : 'unknown',
    reasoning: menu.items.filter((m) => m.effort.length).length,
  }
}
async function main() {
  if (!process.argv.includes('--fixtures'))
    throw Error('Requires --fixtures and explicit CLI fixtures in tmp/agent-fixtures/bin')
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-native-'))
  try {
    const kinds = ['dsh', 'claude', 'opencode']
    if (process.argv.includes('--chatgpt')) kinds.unshift('codex')
    for (const kind of kinds) {
      try {
        const row = await check(kind, work)
        report.adapters.push(row)
        console.log(row)
      } catch (e) {
        report.adapters.push({ kind, failed: true })
        console.error(kind, e.message.slice(0, 160))
        process.exitCode = 1
      }
    }
    report.passed = !process.exitCode
    fs.writeFileSync(path.join(root, 'docs/connect/agents.json'), JSON.stringify(report, null, 2) + '\n')
  } finally {
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 180 })
  }
}
main().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
