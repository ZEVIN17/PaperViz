'use strict'
// Discovery only checks standard executable paths. It never runs a candidate or reads account files.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { findCodex } = require('./codex.cjs')
const companion = require('./companion.cjs')
const acp = ['agy', 'dsh', ...companion.kinds]
const native = ['codex', 'claude', ...acp]
const labels = {
  codex: 'Codex',
  claude: 'Claude Code',
  dsh: 'DeepSeek Harness',
  agy: 'Google Antigravity',
  workbuddy: 'WorkBuddy',
  opencode: 'OpenCode',
  local: 'Local model',
  api: 'API',
}
const routes = {
  codex: 'https://developers.openai.com/codex/cli/',
  claude: 'https://code.claude.com/docs/en/setup',
  dsh: 'https://github.com/deepseek-ai/deepseek-harness',
  agy: 'https://antigravity.google/docs/ide/extensions/acp/',
  workbuddy: 'https://www.codebuddy.cn/docs/cli/quickstart',
  opencode: 'https://opencode.ai/docs/cli/acp/',
  local: 'https://ollama.com/download',
  zotero: 'https://www.zotero.org/download/',
  zoteroKeys: 'https://www.zotero.org/settings/keys',
  vault: 'https://obsidian.md/download',
}
const dsh = require('./dsh.cjs')
const win = process.platform === 'win32'
function dshInventory(dirs = directories()) {
  return dsh.discover(dirs)
}
function agyInventory(dirs = directories()) {
  return require('./antigravity.cjs').discover(dirs)
}
function companionInventory(name, dirs = directories()) {
  return companion.discover(name, dirs)
}
function findAgent(name, source) {
  if (companion.kinds.includes(name)) return dsh.selected(companionInventory(name), source)?.file || null
  if (name === 'agy') return dsh.selected(agyInventory(), source)?.file || null
  if (name === 'dsh') return dsh.selected(dshInventory(), source)?.file || null
  if (name === 'codex') return findCodex()
  if (!['claude', 'dsh', 'agy', 'ollama'].includes(name)) return null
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
          process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'agy', 'bin'),
          path.join(user, '.local', 'bin'),
          path.join(user, '.antigravity', 'bin'),
        ]
      : [
          '/opt/homebrew/bin',
          '/usr/local/bin',
          path.join(user, '.local/bin'),
          path.join(user, '.antigravity/bin'),
          '/Applications/Ollama.app/Contents/Resources',
        ]),
    ...(process.env.PATH || '').split(path.delimiter),
  ]
  const prefixes = []
  for (const dir of new Set(search)) {
    if (!dir || !path.isAbsolute(dir) || /^[\\/]{2}/.test(dir)) continue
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
function detect(source, agySource, saved = {}) {
  // Share directories only within this probe. PATH and installed tools can
  // change between two visits to Settings.
  const dirs = directories()
  const inventory = dshInventory(dirs)
  const selected = dsh.selected(inventory, source)
  const result = {
    dsh: !!selected,
    dshSources: inventory.items,
    dshDesktop: inventory.gui,
    dshSource: selected?.id || source || '',
  }
  const google = agyInventory(dirs)
  const agy = dsh.selected(google, agySource)
  Object.assign(result, {
    agy: !!agy,
    agySources: google.items,
    agyDesktop: !!google.desktop,
    agySource: agy?.id || agySource || '',
  })
  for (const name of companion.kinds) {
    const found = companionInventory(name, dirs)
    const choice = saved[name + 'Source']
    const picked = dsh.selected(found, choice)
    result[name] = !!picked
    result[name + 'Source'] = picked?.id || choice || ''
    result[name + 'Sources'] = found.items
    result[name + 'Desktop'] = found.gui
  }
  for (const name of ['codex', 'claude', 'ollama'])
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
function executable(kind, source) {
  const binary = findAgent(kind, source)
  if (!binary)
    throw new Error(
      (labels[kind] || 'Agent') + ' · 未找到命令行工具，请先安装 · Install the command-line tool.',
    )
  return binary
}
module.exports = {
  acp,
  companionInventory,
  agyInventory,
  dshInventory,
  native,
  labels,
  routes,
  findAgent,
  detect,
  executable,
  agentEnv,
}
