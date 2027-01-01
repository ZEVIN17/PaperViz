'use strict'
const crypto = require('node:crypto')
const path = require('node:path')
const fs = require('node:fs/promises')
const native = require('node:fs')
const { isMainThread, workerData } = require('node:worker_threads')
// Only the dedicated mirror worker can use blocking I/O. It processes
// one note at a time and yields between batches. Manual exports and
// permission checks on the UI thread stay asynchronous.
const mirror = !isMainThread && (workerData?.mirror === true || !!workerData?.grant)
const io = mirror
  ? {
      realpath: native.realpathSync.native,
      stat: native.statSync,
      access: native.accessSync,
      lstat: native.lstatSync,
      mkdir: native.mkdirSync,
    }
  : fs
const invalid =
  '请选择库内的 Markdown 文件，路径不能含链接、隐藏目录或上级目录 · Choose a Markdown file inside the vault without links, hidden folders or traversal.'
const conflict =
  '笔记已被外部修改，请检查后重新预览 · External edit detected. Check the note and preview again.'
const required = '请先选择笔记库 · Choose a notes folder first.'
const hash = (data) => crypto.hash('sha256', data)
const encode = (value) => encodeURIComponent(value).replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29'))
const safe = (s) =>
  String(s)
    .replace(/[<>:"/\\|?*\0-\x1f]/g, '-')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, 70) || 'Paper'
const deniedName = /^(CON|AUX|PRN|NUL|COM[1-9]|LPT[1-9])(\.|$)/i

async function vaultRoot(vault) {
  if (!vault) throw new Error(required)
  const dir = await io.realpath(vault)
  if (dir !== vault || !(await io.stat(dir)).isDirectory()) throw new Error(invalid)
  await io.access(dir, fs.constants.R_OK | fs.constants.W_OK)
  return dir
}
async function target(dir, relative, makeDirs = false) {
  const parts = relative.split(/[\\/]/)
  if (parts.some((x) => !x || /^[ .]|[ .]$/.test(x) || /[<>:"|?*\0-\x1f]/.test(x) || deniedName.test(x)))
    throw new Error(invalid)
  let file = dir,
    missing = false
  for (let i = 0; i < parts.length; i++) {
    file = path.join(file, parts[i])
    const folder = i < parts.length - 1
    if (missing) continue
    if (makeDirs && folder) {
      try {
        await io.mkdir(file, { mode: 0o700 })
      } catch (e) {
        if (e.code !== 'EEXIST') throw e
      }
    }
    try {
      const stat = await io.lstat(file)
      if (stat.isSymbolicLink() || (folder ? !stat.isDirectory() : !stat.isFile() || stat.nlink > 1))
        throw new Error(invalid)
    } catch (e) {
      if (e.code !== 'ENOENT') throw e
      missing = true
    }
  }
  return file
}
async function read(file) {
  let handle
  try {
    const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0)
    handle = mirror ? native.openSync(file, flags) : await fs.open(file, flags)
    const stat = mirror ? native.fstatSync(handle) : await handle.stat()
    if (!stat.isFile() || stat.nlink > 1) throw Error(invalid)
    if (stat.size > 20 * 1024 * 1024) throw Error('笔记超过 20 MB · Note exceeds 20 MB.')
    const bytes = mirror ? native.readFileSync(handle) : await handle.readFile()
    if (bytes.length !== stat.size) throw Error(conflict)
    return {
      text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes),
      mode: stat.mode & 0o777,
    }
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
    return { text: '', mode: null }
  } finally {
    if (mirror && handle !== undefined) native.closeSync(handle)
    else await handle?.close()
  }
}
// The old exporter named a file after the mutable paper title. Reuse its
// original path only when both the filename suffix and a full source link agree.
async function defaultNote(vault, title, paper) {
  const suffix = ' · ' + hash(String(paper)).slice(0, 8) + '.md'
  const suggested = safe(title).toWellFormed() + suffix
  const candidates = []
  const source = 'paperviz://open/' + encode(paper) + '?page='
  const entries = await fs.opendir(vault)
  for await (const item of entries) {
    if (!item.isFile() || !item.name.endsWith(suffix) || item.name.startsWith('.')) continue
    const { text } = await read(await target(vault, item.name))
    if (text.includes(source)) candidates.push(item.name)
    else if (item.name === suggested && text.includes('<!-- paperviz:')) throw Error(conflict)
  }
  if (candidates.length > 1)
    throw Error('找到多份旧文件，请选择笔记 · Multiple existing notes. Choose a note.')
  return candidates[0] || suggested
}
function parseImages(body) {
  const images = []
  const markdown = body.replace(/data:image\/(png|jpe?g);base64,([a-zA-Z0-9+/=]+)/gi, (_, fmt, b64) => {
    const data = Buffer.from(b64, 'base64')
    const png = data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
    if (!png && data.subarray(0, 3).toString('hex') !== 'ffd8ff')
      throw new Error('无效的图片附件 · Invalid image attachment.')
    const name = 'PaperViz-assets/' + hash(data) + '.' + (png ? 'png' : 'jpg')
    images.push({ data, name })
    return name
  })
  return { images, markdown }
}
function section(before, key) {
  const prefix = '<!-- paperviz:' + key + ':'
  const end = '<!-- /paperviz:' + key + ' -->'
  if (!before.includes(prefix) && !before.includes(end)) return null
  const start = before.indexOf(prefix),
    finish = before.indexOf(end)
  const lineEnd = before.indexOf(' -->', start)
  if (
    start === -1 ||
    finish <= start ||
    before.lastIndexOf(end) !== finish ||
    before.lastIndexOf(prefix) !== start ||
    lineEnd <= start ||
    lineEnd >= finish
  )
    throw new Error(conflict)
  const wrapped = before.slice(lineEnd + 4, finish)
  if (!/^\r?\n/.test(wrapped) || !/\n$/.test(wrapped)) throw new Error(conflict)
  const body = wrapped.slice(wrapped[0] === '\r' ? 2 : 1, wrapped.endsWith('\r\n') ? -2 : -1)
  const digest = before.slice(start + prefix.length, lineEnd)
  return {
    start,
    stop: finish + end.length,
    body,
    digest,
    eol: wrapped.startsWith('\r') ? '\r\n' : '\n',
    valid: digest === hash(body) || digest === hash(body.replaceAll('\r\n', '\n')),
  }
}
function merge(before, key, content) {
  const current = section(before, key)
  if (current && !current.valid) throw new Error(conflict)
  const eol = current?.eol || (before.includes('\r\n') ? '\r\n' : '\n')
  const body = content.replaceAll('\r\n', '\n')
  const patch =
    '<!-- paperviz:' +
    key +
    ':' +
    hash(body) +
    ' -->' +
    eol +
    body.replaceAll('\n', eol) +
    eol +
    '<!-- /paperviz:' +
    key +
    ' -->'
  if (!current)
    return {
      after: before + (before && !before.endsWith('\n') ? eol : '') + (before ? eol : '') + patch + eol,
      patch,
    }
  return { after: before.slice(0, current.start) + patch + before.slice(current.stop), patch }
}

function createVault({ electron, config, set }) {
  const tickets = new Map()
  let writing = false,
    generation = 0
  const reset = () => {
    generation++
    tickets.clear()
  }
  const checkGeneration = (value) => {
    if (value !== generation) throw Error(conflict)
  }
  async function selectVault(defaultPath) {
    const captured = generation
    const { canceled, filePaths } = await electron.dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory'],
      defaultPath,
    })
    if (canceled) return
    const vault = await vaultRoot(await fs.realpath(filePaths[0]))
    checkGeneration(captured)
    reset()
    await set({ vault, note: '', mirror: null })
  }
  async function selectNote({ clear }) {
    const captured = generation
    const vault = await vaultRoot(config().vault)
    let note = ''
    if (!clear) {
      const { canceled, filePaths } = await electron.dialog.showOpenDialog({
        defaultPath: vault,
        properties: ['openFile'],
        filters: [{ name: 'Markdown', extensions: ['md'] }],
      })
      if (canceled) return
      if ((await fs.lstat(filePaths[0])).isSymbolicLink()) throw new Error(invalid)
      note = path.relative(vault, await fs.realpath(filePaths[0]))
      if (!/\.md$/i.test(note)) throw new Error(invalid)
      await target(vault, note)
    }
    checkGeneration(captured)
    reset()
    await set({ note })
  }
  async function preview(data) {
    const captured = generation
    const { paper, id, title, body, page, text } = data
    if (!paper || typeof body !== 'string' || !body.trim())
      throw new Error('没有可导出的内容 · Nothing to export.')
    const vault = await vaultRoot(config().vault)
    const note = data.note || config().note || (await defaultNote(vault, title, paper))
    if (!/\.md$/i.test(note)) throw new Error(invalid)
    const file = await target(vault, note)
    const { text: before, mode } = await read(file)
    const key = hash(JSON.stringify([paper, id || ''])).slice(0, 24)
    const { images, markdown } = parseImages(body)
    const pageNumber = Number.isInteger(page) && page > 0 ? page : 1
    const source =
      `paperviz://open/${encode(paper)}?page=${pageNumber}` +
      (text ? '&text=' + encode(String(text).slice(0, 512)) : '')
    const heading = safe(title).replace(/([\\[\]()])/g, '\\$1')
    const content = (`### [${heading} · p. ${pageNumber}](${source})\n\n` + markdown.trim()).replace(
      /<!--\s*\/?paperviz:/gi,
      '&lt;!--paperviz:',
    )
    const { after, patch } = merge(before, key, content)
    checkGeneration(captured)
    const ticket = crypto.randomUUID()
    // At most three recent previews retain attachment bytes.
    while (tickets.size >= 3) tickets.delete(tickets.keys().next().value)
    tickets.set(ticket, { vault, note, before, after, images, mode, expires: Date.now() + 600000 })
    return {
      ticket,
      note,
      before,
      after,
      patch,
      changed: before !== after,
      attachments: images.map((i) => i.name),
    }
  }
  async function write({ ticket }) {
    const entry = tickets.get(ticket)
    if (writing || !entry || entry.expires < Date.now() || entry.vault !== config().vault)
      throw new Error(conflict)
    writing = true
    const captured = generation
    tickets.delete(ticket)
    const { vault, note, before, after, images, mode } = entry
    try {
      await vaultRoot(vault)
      const file = await target(vault, note, true)
      const check = async () => {
        const current = await read(await target(vault, note))
        checkGeneration(captured)
        if (current.text !== before || current.mode !== mode || vault !== config().vault)
          throw new Error(conflict)
      }
      await check()
      for (const image of images) {
        const output = await target(vault, path.join(path.dirname(note), image.name), true)
        checkGeneration(captured)
        try {
          await fs.writeFile(output, image.data, { flag: 'wx', mode: 0o600 })
        } catch (e) {
          if (e.code !== 'EEXIST' || !image.data.equals(await fs.readFile(output)))
            throw new Error(conflict)
        }
      }
      if (before !== after) {
        const temp = file + '.' + crypto.randomUUID() + '.tmp'
        try {
          await fs.writeFile(temp, after, { flag: 'wx', mode: mode ?? 0o600, flush: true })
          await check()
          if (mode === null) await fs.link(temp, file)
          else await fs.rename(temp, file)
        } finally {
          await fs.rm(temp, { force: true })
        }
      }
      return { note, changed: before !== after }
    } finally {
      writing = false
    }
  }
  async function open({ note }) {
    if (!/\.md$/i.test(note)) throw new Error(invalid)
    const file = await target(await vaultRoot(config().vault), note)
    await fs.access(file)
    await electron.shell.openExternal('obsidian://open?path=' + encodeURIComponent(file))
    return { ok: true }
  }
  return {
    selectVault,
    selectNote,
    preview,
    write,
    open,
    reset,
    test: async () => path.basename(await vaultRoot(config().vault)),
  }
}
module.exports = {
  createVault,
  vaultRoot,
  target,
  read,
  merge,
  section,
  hash,
  encode,
  safe,
  conflict,
  invalid,
}
