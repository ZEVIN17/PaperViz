'use strict'
const fs = require('node:fs/promises')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { discoverLibraries } = require('./libraries.cjs')
const { scope, blocked, identity } = require('./mirror-files.cjs')
const { vaultRoot } = require('./vault.cjs')

const layouts = ['flat', 'topic']
const unavailable =
  '无法读写此目录。请检查权限或重新选择 · Cannot access this folder. Check permissions or choose another.'
const contained = (root, file) => {
  const child = path.relative(root, file)
  return !path.isAbsolute(child) && child !== '..' && !child.startsWith('..' + path.sep)
}

async function entry(file) {
  try {
    return await fs.lstat(file)
  } catch (err) {
    if (err.code !== 'ENOENT') throw err
    return null
  }
}

// Discovery looks only for directory and starter-file names. A folder typed
// by the renderer is never a write destination. The picker is a separate path.
function createWorkspace({ dir, store, electron, config, mirror, vault }) {
  const library = store && path.join(store.root, 'library.sqlite')
  const grants = new Map()
  let session = 0,
    running
  function reset() {
    session++
    grants.clear()
    running = null
  }
  async function plans() {
    const prior = config().vault
    const generation = session
    const isolated = !!process.env.PV_HOME
    const discovery = await discoverLibraries({ electron, dir })
    const documents = isolated ? dir : electron.app?.getPath('documents')
    const parent = documents && (await fs.realpath(documents).catch(() => null))
    const standalone = parent && path.join(parent, 'PaperViz Library')
    const registered = discovery.vaults
    const paths = [...new Set([prior, ...registered, standalone].filter(Boolean))]
    const options = await Promise.all(
      paths.map(async (root) => {
        const saved = root === prior
        const known = registered.includes(root)
        const independent = root === standalone
        const info = { root, saved, known, independent, reuse: false }
        try {
          if (!library || !path.isAbsolute(root) || root === path.parse(root).root) throw blocked()
          if (isolated && !saved && !contained(await fs.realpath(dir), root)) throw blocked()
          if (contained(store.root, root) || contained(path.join(root, 'PaperViz'), store.root))
            throw blocked()
          const existing = await entry(root)
          if (existing) {
            await vaultRoot(root)
            const area = path.join(root, 'PaperViz')
            const item = await entry(area)
            if (item && !item.isDirectory()) throw blocked()
            if (item) {
              const templates = await entry(path.join(area, 'Templates'))
              info.reuse = !!(
                (await entry(path.join(area, 'Start.md')))?.isFile() ||
                (templates?.isDirectory() &&
                  (await entry(path.join(area, 'Templates', 'Reading.md')))?.isFile())
              )
              info.area = identity(area)
            }
            info.stamp = identity(root)
            if (saved && config().mirror) {
              info.repair = !item || scope(library, root) !== config().mirror.key
            }
          } else {
            if (!independent || saved || known || registered.some((v) => contained(v, root)))
              throw blocked()
            await vaultRoot(parent)
            info.parent = identity(parent)
          }
          info.ticket = randomUUID()
        } catch {
          info.unavailable = true
        }
        return info
      }),
    )
    if (generation !== session || prior !== config().vault) throw blocked()
    while (grants.size > 80) grants.delete(grants.keys().next().value)
    // A missing prior vault stays selected so an offline drive cannot silently
    // redirect future notes to the next most recently opened vault.
    const score = (item) => (item.saved ? 0 : item.unavailable ? 4 : item.reuse ? 1 : item.known ? 2 : 3)
    options.sort((a, b) => score(a) - score(b))
    return {
      ...discovery,
      options: options.map(({ stamp, parent, area, ...option }) => {
        if (option.ticket)
          grants.set(option.ticket, { ...option, stamp, parent, area, prior, expires: Date.now() + 900000 })
        return option
      }),
    }
  }
  async function enable({ ticket, layout, allow, zh, manage }) {
    const candidate = grants.get(ticket)
    if (
      allow !== true ||
      !layouts.includes(layout) ||
      !candidate ||
      running ||
      candidate.expires < Date.now() ||
      candidate.prior !== config().vault
    )
      throw blocked()
    const { root, parent, area } = candidate
    const generation = session
    running = ticket
    const guard = () => {
      if (session !== generation || running !== ticket || candidate.prior !== config().vault)
        throw blocked()
    }
    try {
      if (parent) {
        if (identity(path.dirname(root)) !== parent) throw blocked()
        // Never adopt a directory someone else created after the preview.
        await fs.mkdir(root, { mode: 0o700 })
        candidate.stamp = identity(root)
        candidate.parent = null
      }
      await vaultRoot(root)
      const target = path.join(root, 'PaperViz')
      const sub = await entry(target)
      if ((sub ? identity(target) : undefined) !== area) throw blocked()
      const check = () => {
        guard()
        if (identity(root) !== candidate.stamp || (area && area !== identity(target))) throw blocked()
      }
      check()
      const current = config()
      await mirror.activate({
        manage: manage === true,
        vault: root,
        zh: current.vault === root && current.mirror ? current.mirror.zh : zh === true,
        layout,
        check,
        resetVault: vault.reset,
      })
      reset()
    } catch (err) {
      if (['EACCES', 'EPERM', 'EROFS', 'ENOTDIR', 'ENOENT', 'ENOSPC', 'ELOOP'].includes(err.code))
        throw Error(unavailable)
      if (err.code === 'EEXIST') throw blocked()
      throw err
    } finally {
      if (running === ticket) running = null
    }
  }
  async function reveal() {
    const current = await vaultRoot(config().vault)
    if (current !== config().vault) throw blocked()
    const failure = await electron.shell.openPath(current)
    if (failure) throw Error(unavailable)
    return { ok: true }
  }
  return {
    plans,
    enable,
    reveal,
    reset,
    cancel: ({ ticket }) => {
      if (running && ticket === running) reset()
    },
  }
}
module.exports = { createWorkspace, layouts }
