'use strict'
// Only the public agy executable speaks ACP. Desktop helpers, IDE launchers
// and private language servers must not be probed or passed paper content.
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { hash } = require('node:crypto')

function applications(win) {
  const roots = win
    ? [
        process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs'),
        process.env.ProgramFiles,
        process.env.LOCALAPPDATA,
      ]
    : ['/Applications', path.join(os.homedir(), 'Applications')]
  return roots
    .filter((v) => v && path.isAbsolute(v))
    .flatMap((root) =>
      ['Antigravity', 'Google Antigravity'].map((name) => path.join(root, name + (win ? '' : '.app'))),
    )
}
function executable(file) {
  try {
    if (
      !path.isAbsolute(file) ||
      /^[\\/]{2}/.test(file) ||
      !fs.statSync(file, { throwIfNoEntry: false })?.isFile()
    )
      return
    fs.accessSync(file, fs.constants.X_OK)
    const real = fs.realpathSync.native(file)
    if (!/^[\\/]{2}/.test(real)) return real
  } catch {}
}
function discover(dirs, { win = process.platform === 'win32', apps = applications(win) } = {}) {
  const items = [],
    seen = new Set()
  let desktop
  const add = (dir, source) => {
    const file = executable(path.join(dir, win ? 'agy.exe' : 'agy'))
    if (!file || /^(agy-desktop|language_server)/i.test(path.basename(file))) return
    // The official Mac CLI archive contains "antigravity". A public agy
    // symlink to it is valid. Never turn an IDE/GUI launcher into an ACP agent.
    if (
      /^antigravity(?:\.exe)?$/i.test(path.basename(file)) &&
      (win || /\.app\//i.test(file) || source === 'desktop')
    )
      return
    const key = win ? file.toLowerCase() : file
    if (seen.has(key)) return
    seen.add(key)
    items.push({ file, source, id: hash('sha256', key) })
  }
  for (const app of apps) {
    const main = win ? path.join(app, 'Antigravity.exe') : path.join(app, 'Contents/MacOS/Antigravity')
    if (!executable(main)) continue
    desktop ||= win ? main : app
    const base = path.join(app, win ? 'resources' : 'Contents/Resources')
    for (const dir of ['bin', 'app/bin', 'runtime/cli/bin']) add(path.join(base, dir), 'desktop')
    if (win) add(path.join(app, 'bin'), 'desktop')
  }
  for (const dir of dirs) add(dir, 'cli')
  const managed = require('./google-runtime.cjs').available()
  if (managed && win === (process.platform === 'win32')) add(path.dirname(managed), 'managed')
  return { items, desktop }
}
module.exports = { discover }
