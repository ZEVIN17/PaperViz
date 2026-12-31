'use strict'
// Discovery never grants access. Workspace activation needs a separate,
// explicit grant bound to a single detected directory or a native selection.
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')

async function discoverLibraries({ electron, dir }) {
  const isolated = Boolean(process.env.PV_HOME)
  const home = isolated ? dir : os.homedir()
  const base = isolated ? path.join(dir, 'appData') : electron.app?.getPath('appData')
  const win = process.platform === 'win32'
  const exists = async (file) => {
    if (!file) return false
    try {
      const entry = await fs.lstat(file)
      return entry.isDirectory() || entry.isFile()
    } catch {
      return false
    }
  }
  const installed = async (name) => {
    const app = name + '.app'
    const paths = isolated
      ? [path.join(home, 'Applications', app)]
      : win
        ? [
            process.env.ProgramFiles,
            process.env['ProgramFiles(x86)'],
            process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs'),
          ]
            .filter(Boolean)
            .map((root) => path.join(root, name, name + '.exe'))
        : [
            path.join('/Applications', app),
            path.join(home, 'Applications', app),
            path.join('/opt', name.toLowerCase(), name.toLowerCase()),
          ]
    return (await Promise.all(paths.map(exists))).some(Boolean)
  }
  let vaults = []
  if (base) {
    try {
      const registry = path.join(base, 'obsidian', 'obsidian.json')
      const st = await fs.lstat(registry)
      if (st.isFile() && st.size <= 1024 * 1024) {
        const entries = Object.values(JSON.parse(await fs.readFile(registry, 'utf8')).vaults || {})
        // Avoid resolving network shares or opening removable drives in discovery.
        vaults = [
          ...new Set(
            entries
              .filter(
                (e) =>
                  typeof e?.path === 'string' &&
                  path.isAbsolute(e.path) &&
                  !/^[\\/]{2}|[\x00-\x1f]/.test(e.path),
              )
              .sort((a, b) => (b.ts || 0) - (a.ts || 0))
              .map((e) => e.path),
          ),
        ].slice(0, 20)
      }
    } catch {}
  }
  const [obsidian, zotero, profile] = await Promise.all([
    installed('Obsidian'),
    installed('Zotero'),
    exists(base && path.join(base, 'Zotero', 'profiles.ini')),
  ])
  return { obsidian, zotero, profile, vaults }
}

module.exports = { discoverLibraries }
