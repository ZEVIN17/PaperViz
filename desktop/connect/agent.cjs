'use strict'
const { sliceText } = require('../slice-text.cjs')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const http = require('node:http')
const cli = require('./cli.cjs')
const { sharing, normalize, isPage } = require('./agent-share.cjs')
const { propose } = require('./agent-drafts.cjs')
const { once } = require('node:events')

const invalid = '参数无效 · Invalid arguments.'
const missing = '未找到论文或页面尚未索引 · Paper missing or page not yet indexed.'
function createAgent({ db, open, send }) {
  const share = sharing(db)
  return async (op, data = {}, scope = 'library') => {
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(invalid)
    if (op === 'ping') return { version: 1 }
    // Only the trusted desktop IPC can create, extend or revoke grants.
    if (op === 'shareSelection') return share.set(data)
    if (op === 'selectionStatus') return share.describe()
    if (op === 'shareContext') return share.context(data)
    if (op === 'revokeSelection') {
      share.clear(data.paper)
      return { revoked: true }
    }
    if (op === 'selection') return share.selection()
    const restricted = scope === 'selection'
    const grant = restricted || op === 'draft' ? share.read() : null
    if (op === 'search') {
      const q = String(data.q || '')
        .trim()
        .slice(0, 200)
      if (restricted && !grant) return []
      return db
        .prepare(
          `SELECT id,title,author,subtitle FROM papers WHERE NOT deleted AND (? IS NULL OR id=?)
          AND instr(lower(title||' '||ifnull(author,'')||' '||ifnull(subtitle,'')),lower(?))>0
          ORDER BY title LIMIT 40`,
        )
        .all(grant?.paper ?? null, grant?.paper ?? null, q)
    }
    const { paper, page, text } = data
    if (
      typeof paper !== 'string' ||
      (restricted && paper !== grant?.paper) ||
      !db.prepare('SELECT 1 FROM papers WHERE NOT deleted AND id=?').get(paper)
    )
      throw Error(missing)
    if (op === 'draft') {
      const result = propose(db, data, grant)
      if (!result.duplicate) send?.({ type: 'agent-draft', paper })
      return result
    }
    if (!isPage(page)) throw Error(invalid)
    if (restricted && page !== grant.page) throw Error(missing)
    const row = db.prepare('SELECT body FROM pages WHERE paper=? AND num=?').get(paper, page)
    if (!row) throw Error(missing)
    const allowed = restricted ? grant.quote : normalize(row.body)
    if (op === 'verify') {
      if (
        typeof text !== 'string' ||
        text.length > 4000 ||
        !text.isWellFormed() ||
        normalize(text).length < 3
      )
        throw Error(invalid)
      return { paper, page, matched: allowed.includes(normalize(text)) }
    }
    if (op === 'open') {
      if (restricted && text != null && (typeof text !== 'string' || !allowed.includes(normalize(text))))
        throw Error(missing)
      await open(paper, page, typeof text === 'string' ? sliceText(text, 0, 512) : '')
      return { paper, page }
    }
    throw Error(invalid)
  }
}

function bridge(dir, agent, atomic, ownsProfile = false) {
  const state = path.join(dir, 'session.json')
  const command = process.execPath
  const script = path.join(dir, 'cli.cjs')
  const skill = path.join(dir, 'paperviz')
  const setup = () => {
    const server = { command, args: [script, 'mcp'], env: { ELECTRON_RUN_AS_NODE: '1' } }
    return {
      command,
      cli: script,
      skill,
      json: JSON.stringify({ mcpServers: { paperviz: server } }, null, 2),
      toml: `[mcp_servers.paperviz]\ncommand = ${JSON.stringify(command)}\nargs = ${JSON.stringify(server.args)}\nenv = { ELECTRON_RUN_AS_NODE = "1" }`,
    }
  }
  const stat = (file) => fs.lstatSync(file, { throwIfNoEntry: false, bigint: true })
  // Only an Electron process holding the profile lock may retire a stale
  // descriptor. Never follow a redirected directory or delete a later lease.
  function retire(lease) {
    try {
      if (!stat(dir)?.isDirectory()) return
      const current = stat(state)
      if (!current?.isFile() || current.nlink !== 1n) return
      if (lease && ['dev', 'ino', 'ctimeNs'].some((key) => current[key] !== lease[key])) return
      if (lease || ownsProfile) fs.unlinkSync(state)
    } catch {}
  }
  if (ownsProfile) retire()
  function checkFiles() {
    if (
      !stat(dir)?.isDirectory() ||
      stat(state) ||
      stat(skill)?.isSymbolicLink() ||
      stat(script)?.isSymbolicLink() ||
      stat(path.join(skill, 'SKILL.md'))?.isSymbolicLink()
    )
      throw new Error('本机接口文件被占用或包含链接 · Local tool files are busy or linked.')
  }
  // Only the bundled CLI and guide can be reused. Compare the full bytes
  // on every start, on an owned, private, single-link regular file. Systems
  // without no-follow opens keep the original atomic replacement path.
  function matchesBundle(file, bytes) {
    if (!fs.constants.O_NOFOLLOW || !process.geteuid) return false
    const prior = stat(file)
    if (
      !prior?.isFile() ||
      prior.uid !== BigInt(process.geteuid()) ||
      prior.nlink !== 1n ||
      (prior.mode & 0o7777n) !== 0o600n ||
      prior.size !== BigInt(bytes.length)
    )
      return false
    const same = (v) =>
      v &&
      ['dev', 'ino', 'uid', 'mode', 'nlink', 'size', 'mtimeNs', 'ctimeNs'].every((k) => v[k] === prior[k])
    let fd
    try {
      fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK)
      if (!same(fs.fstatSync(fd, { bigint: true }))) return false
      const current = Buffer.alloc(bytes.length)
      return fs.readSync(fd, current) === bytes.length && current.equals(bytes) && same(stat(file))
    } catch {
      return false
    } finally {
      if (fd !== undefined) fs.closeSync(fd)
    }
  }
  function install(file, source) {
    const bytes = fs.readFileSync(source)
    if (!matchesBundle(file, bytes)) atomic(file, bytes)
  }
  let active, pending, lease
  function close() {
    // A pending server has no credentials and will close when listen settles.
    // Calling close() before Node finishes binding can leave startup unresolved.
    pending = null
    if (!active) return
    active.close()
    active.closeAllConnections()
    active = null
    if (lease) retire(lease)
    lease = null
  }
  async function start(stillAllowed = () => true) {
    if (active) return
    if (pending) throw new Error('正在启动代理 · Agent connection already starting.')
    checkFiles()
    const token = crypto.randomBytes(32).toString('hex')
    const authorize = Buffer.from('Bearer ' + token)
    const server = http.createServer({ requestTimeout: 8000, headersTimeout: 5000 }, async (req, res) => {
      const answer = (status, obj) => {
        if (res.destroyed) return
        res.writeHead(status, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          Connection: 'close',
        })
        res.end(JSON.stringify(obj))
      }
      const auth = Buffer.from(req.headers.authorization || '')
      if (
        active !== server ||
        req.method !== 'POST' ||
        req.url !== '/v1' ||
        req.headers.host !== '127.0.0.1:' + server.address().port ||
        req.headers.origin !== undefined ||
        req.headers['content-type'] !== 'application/json' ||
        auth.length !== authorize.length ||
        !crypto.timingSafeEqual(auth, authorize)
      )
        return answer(403, { error: 'Forbidden' })
      if (!req.headers['content-length'] || Number(req.headers['content-length']) > 131072)
        return answer(413, { error: 'Too large' })
      try {
        let body = ''
        req.setEncoding('utf8')
        for await (const chunk of req) body += chunk
        const { op, data } = JSON.parse(body)
        if (active !== server || !['ping', 'search', 'selection', 'draft', 'open', 'verify'].includes(op))
          throw new Error(invalid)
        answer(200, await agent(op, data))
      } catch (e) {
        answer(400, { error: e.message })
      }
    })
    pending = server
    try {
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      if (pending !== server || !stillAllowed()) throw new Error('连接已取消 · Connection cancelled.')
      checkFiles()
      install(script, path.join(__dirname, 'cli.cjs'))
      fs.mkdirSync(skill, { recursive: true, mode: 0o700 })
      install(path.join(skill, 'SKILL.md'), path.join(__dirname, '../../integrations/paperviz/SKILL.md'))
      checkFiles()
      atomic(state, JSON.stringify({ port: server.address().port, token }))
      lease = stat(state)
      active = server
    } catch (e) {
      server.close()
      server.closeAllConnections()
      throw e
    } finally {
      if (pending === server) pending = null
    }
  }
  async function test() {
    if (!active || (await cli.call('ping', {}, dir)).version !== 1)
      throw new Error('请先启用代理 · Enable external agents first.')
    return 'PaperViz CLI · v1'
  }
  return { start, close, test, setup, active: () => Boolean(active?.listening) }
}

module.exports = { bridge, createAgent }
