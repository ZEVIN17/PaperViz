'use strict'
// Discovery only checks standard executable paths. It never runs a candidate or reads account files.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { findCodex } = require('./codex.cjs')
const native = ['codex', 'claude', 'dsh', 'opencode']
const labels = {
  codex: 'Codex',
  claude: 'Claude Code',
  dsh: 'DeepSeek Harness',
  opencode: 'OpenCode',
  local: 'Local model',
  api: 'API',
}
const routes = {
  codex: 'https://developers.openai.com/codex/cli/',
  claude: 'https://code.claude.com/docs/en/setup',
  dsh: 'https://github.com/deepseek-ai/deepseek-harness',
  opencode: 'https://opencode.ai/docs/cli/acp/',
  local: 'https://ollama.com/download',
  zotero: 'https://www.zotero.org/download/',
  zoteroKeys: 'https://www.zotero.org/settings/keys',
  vault: 'https://obsidian.md/download',
}
const win = process.platform === 'win32'
function findAgent(name) {
  if (name === 'codex') return findCodex()
  if (!['claude', 'dsh', 'opencode', 'ollama'].includes(name)) return null
  return locate(name, directories())
}
function directories() {
  const cwd = process.cwd()
  const user = os.homedir()
  const search = [
    ...(win
      ? [
          process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs', 'Ollama'),
          process.env.APPDATA && path.join(process.env.APPDATA, 'npm'),
        ]
      : [
          '/opt/homebrew/bin',
          '/usr/local/bin',
          path.join(user, '.local/bin'),
          path.join(user, '.opencode/bin'),
          '/Applications/Ollama.app/Contents/Resources',
        ]),
    ...(process.env.PATH || '').split(path.delimiter),
  ]
  const prefixes = []
  for (const dir of new Set(search)) {
    if (!dir || !path.isAbsolute(dir)) continue
    const absolute = path.resolve(dir)
    if (absolute === cwd || !fs.existsSync(dir)) continue
    // Compute the prefix once per probe. Keep drive-relative Windows
    // roots in the same form as path.join(dir, executable).
    prefixes.push(win ? path.join(dir, path.sep) : absolute === '/' ? '/' : absolute + '/')
  }
  return prefixes
}

function locate(name, dirs) {
  const relative = name + (win ? '.exe' : '')
  for (const prefix of dirs) {
    const file = prefix + relative
    try {
      // A missing file is the usual result, even with a working installation.
      if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) continue
      fs.accessSync(file, fs.constants.X_OK)
      return file
    } catch {}
  }
  return null
}
function detect() {
  // Share directories only within this probe. PATH and installed tools can
  // change between two visits to Settings.
  const dirs = directories()
  const result = {}
  for (const name of [...native, 'ollama'])
    result[name] = Boolean(name === 'codex' ? findCodex() : locate(name, dirs))
  return result
}
function agentEnv() {
  return Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      /^(HOME|USER|LANG|LC_ALL|TMPDIR|TMP|TEMP|SYSTEMROOT|WINDIR|PATHEXT|USERPROFILE|LOCALAPPDATA|APPDATA|HTTPS?_PROXY|NO_PROXY|PATH)$/i.test(
        key,
      ),
    ),
  )
}
function executable(kind) {
  const binary = findAgent(kind)
  if (!binary)
    throw new Error(
      (labels[kind] || 'Agent') + ' · 未找到命令行工具，请先安装 · Install the command-line tool.',
    )
  return binary
}
module.exports = { native, labels, routes, findAgent, detect, executable, agentEnv }
