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
  for (const dir of new Set(search)) {
    if (!dir || !path.isAbsolute(dir) || path.resolve(dir) === process.cwd()) continue
    const candidates = [name + (win ? '.exe' : '')]
    for (const rel of candidates) {
      const file = path.join(dir, rel)
      try {
        fs.accessSync(file, fs.constants.X_OK)
        if (fs.statSync(file).isFile()) return file
      } catch {}
    }
  }
  return null
}
function detect() {
  return Object.fromEntries([...native, 'ollama'].map((name) => [name, Boolean(findAgent(name))]))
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
