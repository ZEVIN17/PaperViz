'use strict'
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { hash } = require('node:crypto')

const brands = [
  'DeepSeek Harness',
  'DeepSeek Harness Desktop',
  'DeepSeek',
  'DSH',
  'DSH Desktop',
  'DSH NEXT',
  'DSH Next',
  'DSH Desktop Next',
  'deepseek-harness',
  'dsh-desktop',
  'dsh-desktop-next',
]
let extra = [],
  custom
function additional(app) {
  custom = app
}
// Only query OS registration records. Do not scan home directories or start a provider.
async function refresh() {
  const { execFile } = require('node:child_process')
  const read = (cmd, args) =>
    new Promise((resolve) =>
      execFile(cmd, args, { timeout: 4000, windowsHide: true, maxBuffer: 1024 * 1024 }, (_, out) =>
        resolve(out || ''),
      ),
    )
  if (process.platform === 'darwin') {
    const ids = ['ai.deepseek.dsh.desktop.next', 'ai.deepseek.dsh.desktop', 'com.deepseek.dsh']
    const lines = await read('/usr/bin/mdfind', [
      ids.map((id) => "kMDItemCFBundleIdentifier == '" + id + "'").join(' || '),
    ])
    extra = lines
      .split('\n')
      .filter((s) =>
        /^\/(?:Applications|Users\/[^/]+\/Applications|Volumes\/[^/]+\/Applications)\/[^\n]+\.app$/i.test(
          s,
        ),
      )
      .slice(0, 20)
  } else if (process.platform === 'win32' && process.env.SystemRoot) {
    const reg = path.join(process.env.SystemRoot, 'System32', 'reg.exe')
    const roots = ['HKCU', 'HKLM', 'HKLM\\SOFTWARE\\WOW6432Node'].map(
      (h) =>
        h +
        '\\' +
        (h.endsWith('Node') ? '' : 'SOFTWARE\\') +
        'Microsoft\\Windows\\CurrentVersion\\Uninstall',
    )
    const data = await Promise.all(
      roots.map((root) => read(reg, ['query', root, '/s', '/v', 'InstallLocation'])),
    )
    extra = data
      .flatMap((out) =>
        out.split(/\r?\n/).map((l) => l.match(/^\s*InstallLocation\s+REG_SZ\s+([A-Z]:\\.+?)\\?\s*$/i)?.[1]),
      )
      .filter((dir) => dir && brands.some((b) => b.toLowerCase() === path.basename(dir).toLowerCase()))
      .slice(0, 20)
  }
}
function applications(win) {
  const roots = win
    ? [
        process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs'),
        process.env.ProgramFiles,
        process.env['ProgramFiles(x86)'],
        process.env.LOCALAPPDATA,
      ]
    : ['/Applications', path.join(os.homedir(), 'Applications')]
  return [
    ...new Set([
      ...roots
        .filter((v) => v && path.isAbsolute(v))
        .flatMap((root) => brands.map((name) => path.join(root, name + (win ? '' : '.app')))),
      ...extra,
      ...(custom ? [custom] : []),
    ]),
  ]
}
// A packaged DSH CLI is an Electron Node bootstrap, never an arbitrary script.
// The executable and entry must be in the same local app.
function companion(file, win) {
  if (!/(?:^|[\\/])(?:app|app\.asar(?:\.unpacked)?)[\\/]lib[\\/]desktop-cli\.js$/i.test(file)) return
  const resources = path.dirname(path.dirname(path.dirname(file)))
  if (path.basename(resources).toLowerCase() !== 'resources') return
  const app = win ? path.dirname(resources) : path.resolve(resources, '../..')
  const base = win ? app : path.join(app, 'Contents/MacOS')
  for (const name of new Set([path.basename(app, '.app'), ...brands])) {
    const bin = path.join(base, name + (win ? '.exe' : ''))
    try {
      if (!fs.statSync(bin, { throwIfNoEntry: false })?.isFile()) continue
      fs.accessSync(bin, win ? fs.constants.F_OK : fs.constants.X_OK)
      const real = fs.realpathSync.native(bin)
      if (real.startsWith(fs.realpathSync.native(app) + path.sep)) return real
    } catch {}
  }
}
const unsafe = /[\r\n"%!&|<>^]/
function discover(dirs, { win = process.platform === 'win32', apps = applications(win) } = {}) {
  const seen = new Set(),
    items = []
  let gui = false
  function candidate(file, name, app) {
    try {
      if (!path.isAbsolute(file) || /^[\\/]{2}/.test(file) || (win && unsafe.test(file))) return
      if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) return
      const js = file.endsWith('desktop-cli.js')
      if (js && !companion(file, win)) return
      if (!js) fs.accessSync(file, fs.constants.X_OK)
      // Electron virtual ASAR entries may be present without an unpacked file.
      const real =
        js && file.includes('app.asar' + path.sep)
          ? path.join(fs.realpathSync.native(app), path.relative(app, file))
          : fs.realpathSync.native(file)
      if (/^[\\/]{2}/.test(real) || (app && !real.startsWith(fs.realpathSync.native(app) + path.sep)))
        return
      const key = win ? real.toLowerCase() : real
      if (seen.has(key)) {
        const old = items.find((i) => i.id === hash('sha256', key))
        if (name && old) {
          old.label = name
          old.source = 'desktop'
        }
        return true
      }
      if (win && unsafe.test(real)) return
      const desktop =
        !!app || /[\\/]resources[\\/]runtime[\\/]cli[\\/]bin[\\/]dsh(?:\.cmd|\.exe)?$/i.test(real)
      seen.add(key)
      items.push({
        id: hash('sha256', key),
        source: desktop ? 'desktop' : 'cli',
        file: desktop ? real : file,
        ...(name && { label: name }),
      })
      return true
    } catch {}
  }
  for (const dir of dirs)
    for (const name of win ? ['dsh.exe', 'dsh.cmd'] : ['dsh']) candidate(path.join(dir, name))
  for (const app of apps) {
    try {
      if (!fs.statSync(app, { throwIfNoEntry: false })?.isDirectory()) continue
    } catch {
      continue
    }
    const base = win ? path.join(app, 'resources') : path.join(app, 'Contents', 'Resources')
    if (!path.isAbsolute(app) || /^[\\/]{2}/.test(app)) continue
    const label = path.basename(app, '.app')
    if (!win || fs.existsSync(path.join(base, 'app.asar')) || fs.existsSync(path.join(base, 'app')))
      gui = true
    const launchers = [
      ...['runtime/cli/bin', 'bin'].flatMap((dir) =>
        (win ? ['dsh.cmd', 'dsh.exe'] : ['dsh']).map((n) => path.join(base, dir, n)),
      ),
      ...['app', 'app.asar.unpacked', 'app.asar'].map((folder) =>
        path.join(base, folder, 'lib', 'desktop-cli.js'),
      ),
    ]
    for (const entry of launchers) if (candidate(entry, label, app)) break
  }
  return { items, gui: gui || items.some((i) => i.source === 'desktop') }
}
function selected({ items }, choice) {
  // Do not switch a saved grant to a different installation after PATH changes.
  if (choice === 'legacy') return items.find((i) => i.source === 'cli')
  return choice ? items.find((i) => i.id === choice) : items[0]
}
function launcher(bin, win = process.platform === 'win32', systemRoot = process.env.SystemRoot) {
  const args = ['--profile', 'acp']
  if (bin.endsWith('desktop-cli.js')) {
    const runner = companion(bin, win)
    if (!runner) throw Error('DSH 启动入口已变化，请重新检测 · DSH installation changed.')
    return { bin: runner, args: [bin, ...args], electron: true }
  }
  if (!win || !/\.cmd$/i.test(bin)) return { bin, args }
  // cmd.exe must parse a .cmd. Both arguments are constants. No user
  // content, model ID, profile name or prompt enters this command line.
  if (
    !path.win32.isAbsolute(bin) ||
    unsafe.test(bin) ||
    !/[\\/]dsh\.cmd$/i.test(bin) ||
    !systemRoot ||
    !path.win32.isAbsolute(systemRoot)
  )
    throw Error('Unsupported DSH launcher path')
  return {
    bin: path.win32.join(systemRoot, 'System32', 'cmd.exe'),
    args: ['/d', '/v:off', '/s', '/c', '""' + bin + '" --profile acp"'],
    windowsVerbatimArguments: true,
  }
}
module.exports = { discover, selected, launcher, additional, refresh }
