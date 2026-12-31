'use strict'
// The official external client receives a temporary profile containing only
// the user-visible configuration. No login, account or model request.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { spawn, execFileSync } = require('node:child_process')
const { createInterface } = require('node:readline')
const { once } = require('node:events')
const { findCodex } = require('../../desktop/connect/codex.cjs')

async function withMcpClient({ p, temp, check, report }, run) {
  const binary = findCodex()
  assert(binary, 'The offline probe requires an installed Codex CLI.')
  const toml = await p.getByLabel('Codex · TOML').inputValue()
  const skill = await p.getByLabel('Skill folder').inputValue()
  const home = path.join(temp, 'external')
  const cwd = path.join(temp, 'empty')
  fs.mkdirSync(cwd)
  fs.mkdirSync(home)
  const skillDir = path.join(home, '.agents/skills/paperviz')
  fs.cpSync(skill, skillDir, { recursive: true })
  const env = {
    PATH: process.env.PATH,
    HOME: home,
    CFFIXED_USER_HOME: home,
    USERPROFILE: home,
    CODEX_HOME: home,
    TMPDIR: temp,
  }
  const config =
    'cli_auth_credentials_store = "file"\nweb_search = "disabled"\ncheck_for_update_on_startup = false\n[analytics]\nenabled = false\n[features]\napps = false\nshell_tool = false\nhooks = false\nplugins = false\n' +
    toml +
    '\n'
  fs.writeFileSync(path.join(home, 'config.toml'), config)
  const mac = process.platform === 'darwin'
  const command = mac ? '/usr/bin/sandbox-exec' : binary
  const args = mac
    ? [
        '-p',
        '(version 1)(allow default)(deny network-outbound)(allow network-outbound (remote ip "localhost:*"))',
        binary,
      ]
    : []
  report.networkPolicy = mac ? 'loopback only via sandbox-exec' : 'no network sandbox'
  report.version = execFileSync(command, [...args, '--version'], { cwd, env, encoding: 'utf8' }).trim()
  const child = spawn(command, [...args, 'app-server', '--stdio'], {
    cwd,
    env,
    stdio: ['pipe', 'pipe', 'ignore'],
  })
  const lines = createInterface({ input: child.stdout })
  const pending = new Map()
  child.on('exit', () => {
    for (const cell of pending.values()) cell.reject(Error('External client exited early.'))
  })
  let seq = 0
  const write = (msg) => child.stdin.write(JSON.stringify(msg) + '\n')
  lines.on('line', (s) => {
    const m = JSON.parse(s)
    if (m.method && m.id != null)
      return write({ id: m.id, error: { code: -32601, message: 'Disabled in isolated test' } })
    const cell = pending.get(m.id)
    if (!cell) return
    m.error ? cell.reject(new Error(m.error.message)) : cell.resolve(m.result)
  })
  async function request(method, params) {
    const key = ++seq
    const wait = Promise.withResolvers()
    pending.set(key, wait)
    const timer = setTimeout(() => wait.reject(new Error('Timeout: ' + method)), 16000)
    try {
      write({ id: key, method, params })
      return await wait.promise
    } finally {
      clearTimeout(timer)
      pending.delete(key)
    }
  }
  try {
    await request('initialize', {
      clientInfo: { name: 'paperviz_mcp_review', title: 'PaperViz client test', version: '1.0.0' },
      capabilities: { experimentalApi: true },
    })
    write({ method: 'initialized', params: {} })
    const skills = await request('skills/list', { cwds: [cwd], forceReload: true })
    const registeredSkill = skills.data.flatMap((t) => t.skills).find((t) => t.name === 'paperviz')
    assert(registeredSkill?.enabled, 'Skill was not enabled under the test home.')
    assert.equal(fs.realpathSync(registeredSkill.path), fs.realpathSync(path.join(skillDir, 'SKILL.md')))
    check(
      'The official client loaded the bundled Skill from the temporary user’s .agents/skills directory.',
    )
    const thread = await request('thread/start', {
      cwd,
      ephemeral: true,
      approvalPolicy: 'never',
      sandbox: 'read-only',
    })
    assert.equal(thread.sandbox.type, 'readOnly')
    const threadId = thread.thread.id
    const list = await request('mcpServerStatus/list', { threadId, serverName: 'paperviz' })
    const registered = list.data.find((t) => t.name === 'paperviz')
    assert(registered, 'PaperViz was not discovered')
    report.tools = Object.keys(registered.tools).sort()
    assert.deepEqual(report.tools, [
      'paperviz_draft',
      'paperviz_open',
      'paperviz_search',
      'paperviz_selection',
      'paperviz_verify',
    ])
    check('The official Codex client discovered all five tools from the displayed TOML configuration.')
    const tool = async (name, args = {}, deny = false) => {
      const response = await request('mcpServer/tool/call', {
        threadId,
        server: 'paperviz',
        tool: 'paperviz_' + name,
        arguments: args,
      })
      report.calls.push({ name, denied: !!response.isError })
      const text = response.content[0]?.text
      assert.equal(!!response.isError, deny, deny ? 'Expected refusal for ' + name : text)
      return deny ? text : JSON.parse(text)
    }
    await run(tool)
  } finally {
    child.stdin.end()
    if (child.exitCode == null && !child.signalCode) {
      const timeout = setTimeout(() => child.kill(), 1500)
      await once(child, 'exit')
      clearTimeout(timeout)
    }
    lines.close()
  }
}

module.exports = { withMcpClient }
