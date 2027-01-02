'use strict'
// Public CLI distributions only. Never read desktop account stores, invoke
// package install hooks or treat a GUI launcher as a model service.
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { hash, createHash } = require('node:crypto')
const { execFile } = require('node:child_process')
const { pipeline } = require('node:stream/promises')
const { Transform } = require('node:stream')
const extract = require('node:util').promisify(execFile)
const kinds = ['workbuddy', 'opencode']
const cli = { workbuddy: 'codebuddy', opencode: 'opencode' }
const names = {
  workbuddy: ['WorkBuddy', 'CodeBuddy'],
  opencode: ['OpenCode'],
}
const tencent = {
  version: '2.193.0',
  url: 'https://registry.npmjs.org/@tencent-ai/codebuddy-code/-/codebuddy-code-2.193.0.tgz',
  sha: 'f3ae1329202120a535808401fce137d4bf7a75e9a6307fb0148e85fcb28bf8b1',
  tree: '32d8bd3088912064cc2223c216670ec739c04d35cb4a762ad7a5a492da7179a8',
  root: 'package',
  entry: 'bin/codebuddy',
}
const builds = {
  'darwin-arm64': { workbuddy: tencent },
  'win32-x64': { workbuddy: tencent },
}
const platform = process.platform + '-' + process.arch
let parent
function location(root) {
  parent = path.join(root, 'components')
}
function managed(kind, spec = builds[platform]?.[kind]) {
  if (parent && spec) return path.join(parent, kind + '-' + spec.version)
}
function executable(file) {
  try {
    if (!file || !path.isAbsolute(file) || /^[\\/]{2}/.test(file)) return
    if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) return
    fs.accessSync(file, fs.constants.X_OK)
    const resolved = fs.realpathSync.native(file)
    if (!/^[\\/]{2}/.test(resolved)) return resolved
  } catch {}
}
function discover(
  kind,
  dirs,
  { win = process.platform === 'win32', home = os.homedir(), data = process.env.LOCALAPPDATA, apps } = {},
) {
  if (!kinds.includes(kind)) throw Error('Unknown provider')
  const items = []
  function add(file, source = 'cli', label) {
    const real = executable(file)
    if (!real) return
    const id = hash('sha256', win ? real.toLowerCase() : real)
    if (!items.some((item) => item.id === id)) items.push({ file: real, id, source, label })
  }
  const binary = cli[kind] + (win ? '.exe' : '')
  if (kind === 'opencode') add(path.join(home, '.opencode/bin', binary))
  const extra = [
    path.join(home, '.local/bin'),
    path.join(home, '.npm-global/bin'),
    path.join(home, '.codebuddy/bin'),
  ]
  if (!win) {
    const versions = path.join(home, '.nvm/versions/node')
    try {
      for (const v of fs
        .readdirSync(versions)
        .filter((s) => /^v\d+\.\d+\.\d+$/.test(s))
        .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
        .slice(0, 8))
        extra.push(path.join(versions, v, 'bin'))
    } catch {}
  }
  for (const dir of new Set([...dirs, ...extra])) {
    add(path.join(dir, binary))
    // Resolve npm shims to the known JS/native entrypoint. No cmd.exe or
    // powershell, interpolated arguments or reliance on a global Node.
    if (kind === 'workbuddy') {
      add(path.join(dir, 'node_modules/@tencent-ai/codebuddy-code/bin/codebuddy'))
      if (!win) add(path.resolve(dir, '../lib/node_modules/@tencent-ai/codebuddy-code/bin/codebuddy'))
    }
    if (win && kind === 'opencode') {
      add(path.join(dir, 'node_modules/opencode-ai/bin/opencode.exe'))
      add(path.join(dir, 'node_modules/opencode-windows-x64/bin/opencode.exe'))
    }
  }
  const roots =
    apps ||
    (win
      ? [data && path.join(data, 'Programs'), process.env.ProgramFiles, data]
      : ['/Applications', path.join(home, 'Applications')])
  let gui = false
  for (const root of roots.filter(Boolean))
    for (const name of names[kind]) {
      const app = path.join(root, name + (win ? '' : '.app'))
      if (!fs.existsSync(app)) continue
      gui = true
      const files = path.join(app, win ? 'resources' : 'Contents/Resources')
      for (const sub of ['bin', 'cli/bin', 'runtime/cli/bin', 'cli', ''])
        add(path.join(files, sub, binary), 'desktop', name)
      if (kind === 'workbuddy')
        add(
          path.join(files, 'app.asar.unpacked/node_modules/@tencent-ai/codebuddy-code/bin/codebuddy'),
          'desktop',
          name,
        )
    }
  const spec = builds[platform]?.[kind]
  if (managed(kind)) {
    const file = path.join(managed(kind), spec.entry)
    if (executable(file) === path.resolve(file)) add(file, 'managed')
  }
  return { items, gui }
}

// Both distributors ship supporting code and native libraries. Verify the
// complete unpacked payload, including paths, before trusting any entry.
async function tree(folder, signal) {
  const files = []
  let bytes = 0
  function walk(dir) {
    if (!fs.lstatSync(dir).isDirectory()) throw Error('Invalid component')
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, item.name)
      if (item.isDirectory()) walk(file)
      else if (item.isFile() && files.length < 12000)
        files.push(path.relative(folder, file).split(path.sep).join('/'))
      else throw Error('Invalid entry')
    }
  }
  walk(folder)
  const digest = createHash('sha256')
  const sorted = files.sort()
  for (let i = 0; i < sorted.length; i++) {
    if (!(i % 96)) await new Promise((resolve) => setImmediate(resolve))
    signal.throwIfAborted()
    const rel = sorted[i],
      file = path.join(folder, rel)
    const stat = fs.lstatSync(file)
    if (!stat.isFile() || stat.nlink !== 1 || (bytes += stat.size) > 550000000) throw Error('Invalid entry')
    const h = createHash('sha256')
    if (stat.size < 1048576) h.update(fs.readFileSync(file))
    else for await (const data of fs.createReadStream(file, { signal })) h.update(data)
    digest.update(rel + '\0' + h.digest('hex') + '\n')
  }
  return digest.digest('hex')
}
async function verified(kind, file, signal) {
  const root = managed(kind)
  if (!root || !file) return
  const spec = builds[platform][kind]
  if (path.resolve(file) !== path.resolve(root, spec.entry)) return
  if ((await tree(root, signal)) !== spec.tree)
    throw Error('组件已变更，请重新安装 · Component changed. Reinstall it.')
}
function launcher(kind, file, args) {
  // The CodeBuddy npm package ships a Node shebang on both platforms.
  if (kind === 'workbuddy' && !file.toLowerCase().endsWith('.exe')) {
    const fd = fs.openSync(file, 'r')
    const first = Buffer.alloc(120)
    try {
      fs.readSync(fd, first, 0, first.length, 0)
    } finally {
      fs.closeSync(fd)
    }
    if (/^#!.*\bnode\b/.test(first.toString().split('\n')[0]))
      return { bin: process.execPath, args: [file, ...args], electron: true }
  }
  return { bin: file, args }
}
function ensureDir(dir) {
  try {
    fs.mkdirSync(dir, { mode: 0o700 })
  } catch (e) {
    if (e.code !== 'EEXIST') throw e
  }
  if (!fs.lstatSync(dir).isDirectory()) throw Error('Invalid component folder')
}
async function install(kind, signal, get = fetch, spec = builds[platform]?.[kind]) {
  if (kind !== 'workbuddy' || !spec || !parent)
    throw Error('请使用官方安装指南 · Use the installation guide.')
  ensureDir(parent)
  const dest = managed(kind, spec)
  if (fs.existsSync(dest)) {
    if ((await tree(dest, signal)) === spec.tree) return path.join(dest, spec.entry)
    throw Error(
      '已有组件校验失败，请使用官方安装指南 · Existing component changed. Use the installation guide.',
    )
  }
  const stage = fs.mkdtempSync(path.join(parent, '.install-'))
  const raw = path.join(stage, 'download')
  try {
    const response = await get(spec.url, {
      signal,
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    })
    if (response.status !== 200 || response.redirected || !response.body) throw Error('Download failed')
    let bytes = 0
    const digest = createHash('sha256')
    await pipeline(
      response.body,
      new Transform({
        transform(data, _, next) {
          if ((bytes += data.length) > 300000000) return next(Error('Oversize'))
          digest.update(data)
          next(null, data)
        },
      }),
      fs.createWriteStream(raw, { flags: 'wx', mode: 0o600 }),
      { signal },
    )
    if (digest.digest('hex') !== spec.sha) throw Error('Invalid archive')
    const system = process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32') : '/usr/bin'
    const tar = path.join(system, process.platform === 'win32' ? 'tar.exe' : 'tar')
    await extract(tar, ['-xf', raw, '-C', stage], {
      signal,
      env: { PATH: system, SystemRoot: process.env.SystemRoot },
      windowsHide: true,
      timeout: 90000,
    })
    const source = path.join(stage, spec.root)
    if ((await tree(source, signal)) !== spec.tree || !fs.lstatSync(path.join(source, spec.entry)).isFile())
      throw Error('Invalid component')
    signal.throwIfAborted()
    if (fs.existsSync(dest)) throw Error('Destination occupied')
    fs.renameSync(source, dest)
    return path.join(dest, spec.entry)
  } catch (e) {
    throw Error(
      signal.aborted
        ? '下载已停止 · Download stopped'
        : '组件下载或校验失败，请重试。 · Download or verification failed. Retry.',
      { cause: e },
    )
  } finally {
    await fs.promises.rm(stage, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
  }
}
module.exports = { kinds, builds, location, discover, launcher, verified, tree, install }
