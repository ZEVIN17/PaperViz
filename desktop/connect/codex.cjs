'use strict'
// All credentials stay with the official app-server. No config or auth files are read here.
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { spawn, execFile } = require('node:child_process')
const { promisify } = require('node:util')
const { createInterface } = require('node:readline')
const { EventEmitter } = require('node:events')

const offline = 'Codex 已断开，请重试 · Codex disconnected. Retry to reconnect.'
const noLogin = '请先在 Codex 登录 · Sign in to Codex first.'
const upgrade = '当前 Codex 不支持隔离会话，请更新 · Update Codex for isolated, tool-free sessions.'
const refused = 'Codex 未启用只读隔离，已中止 · Codex did not confirm read-only isolation.'
const stopped = '已停止 · Stopped'
function rpcError(error) {
  // A workspace discovery timeout is not a sign-out. Keep the connection
  // and let the reader decide when to try again, without replaying a turn.
  if (error.code === -32603 && error.message === 'workspace routing discovery timed out')
    return new Error(
      'Codex 工作区连接超时。请检查网络和工作区，稍后重试。 · Codex workspace connection timed out. Check the network and workspace, then retry.',
    )
  return new Error(`Codex 请求失败 · ${error.code} ${String(error.message).slice(0, 200)}`)
}
const cleanEnv = () =>
  Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      /^(HOME|PATH|TMPDIR|TMP|TEMP|LANG|USER|LC_ALL|SYSTEMROOT|WINDIR|PATHEXT|USERPROFILE|LOCALAPPDATA|APPDATA|HTTPS?_PROXY|NO_PROXY)$/i.test(
        key,
      ),
    ),
  )
const win = process.platform === 'win32'
function findCodex() {
  const roots = (process.env.PATH || '').split(path.delimiter).filter((p) => path.isAbsolute(p))
  const apps = win
    ? []
    : [
        '/Applications/Codex.app/Contents/Resources',
        '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS',
        '/opt/homebrew/bin',
        '/usr/local/bin',
        path.join(os.homedir(), '.local/bin'),
      ]
  if (win && process.env.APPDATA) roots.push(path.join(process.env.APPDATA, 'npm'))
  for (const dir of [...apps, ...roots]) {
    const candidates = [win ? 'codex.exe' : 'codex']
    if (win) {
      const vendor = 'vendor/x86_64-pc-windows-msvc/codex/codex.exe'
      candidates.push(
        'node_modules/@openai/codex/' + vendor,
        'node_modules/@openai/codex/node_modules/@openai/codex-win32-x64/' + vendor,
      )
    }
    for (const candidate of candidates) {
      const file = path.join(dir, candidate)
      try {
        fs.accessSync(file, fs.constants.X_OK)
        if (fs.statSync(file).isFile()) return file
      } catch {}
    }
  }
  return null
}

// Older servers can ignore unknown JSON keys. Detect support before sending any paper.
let verifiedBinary
async function requireIsolation(binary) {
  const stat = fs.statSync(binary)
  const id = [binary, stat.dev, stat.ino, stat.size, stat.mtimeMs].join(':')
  if (verifiedBinary === id) return
  const out = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'paperviz-schema-'))
  try {
    await promisify(execFile)(binary, ['app-server', 'generate-ts', '--experimental', '--out', out], {
      timeout: 20000,
      cwd: out,
      env: cleanEnv(),
      windowsHide: true,
    })
    const schema = await fs.promises.readFile(path.join(out, 'v2/ThreadStartParams.ts'), 'utf8')
    if (!schema.includes('isolatedDynamicTools')) throw new Error(upgrade)
    verifiedBinary = id
  } catch {
    throw new Error(upgrade)
  } finally {
    await fs.promises.rm(out, { recursive: true, force: true })
  }
}

class Rpc extends EventEmitter {
  constructor(binary, cwd) {
    super()
    this.pending = new Map()
    this.turns = new Map()
    this.seq = 0
    this.child = spawn(
      binary,
      [
        'app-server',
        '--stdio',
        '-c',
        'features.hooks=false',
        '-c',
        'features.apps=false',
        '-c',
        'features.plugins=false',
        '-c',
        'features.shell_tool=false',
        '-c',
        'analytics.enabled=false',
        '-c',
        'web_search="disabled"',
      ],
      { cwd, env: cleanEnv(), windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] },
    )
    this.child.once('error', () => this.close())
    this.child.once('exit', () => this.close())
    this.child.stdin.on('error', () => this.close())
    this.lines = createInterface({ input: this.child.stdout })
    this.lines.on('line', (line) => {
      let msg
      try {
        msg = JSON.parse(line)
      } catch {
        return this.close()
      }
      const { id, method, params, result, error } = msg
      if (method && id != null) {
        // No file, command, approval, OAuth refresh or other server-initiated calls.
        this.write({ id, error: { code: -32601, message: 'Method disabled in PaperViz' } })
      } else if (method) {
        if (method === 'account/updated' || method === 'account/login/completed') {
          if (method === 'account/login/completed') this.accountInitialized = true
          this.accountCheck = undefined
        }
        if (params?.threadId) this.turns.get(params.threadId)?.receive(method, params)
        else this.emit('notification', method, params)
      } else if (this.pending.has(id)) {
        const callback = this.pending.get(id)
        this.pending.delete(id)
        callback(error ? rpcError(error) : null, result)
      }
    })
    this.lines.on('error', () => this.close())
  }
  write(msg) {
    if (!this.dead) this.child.stdin.write(JSON.stringify(msg) + '\n')
  }
  call(method, params = {}, optionalMs = 2200) {
    return new Promise((resolve, reject) => {
      if (this.dead) return reject(new Error(offline))
      const id = ++this.seq
      // Delayed quota reads and disposal acknowledgements must not
      // disconnect unrelated conversations or sibling translations.
      const optional = method === 'account/rateLimits/read' || method === 'thread/unsubscribe'
      const timeout = setTimeout(
        () => {
          if (!optional) return this.close()
          this.pending.delete(id)
          reject(new Error(offline))
        },
        optional ? optionalMs : 45000,
      )
      this.pending.set(id, (err, data) => {
        clearTimeout(timeout)
        if (err) reject(err)
        else resolve(data)
      })
      this.write({ id, method, params })
    })
  }
  async init() {
    await this.call('initialize', {
      clientInfo: { name: 'paperviz', title: 'PaperViz', version: require('../../package.json').version },
      capabilities: { experimentalApi: true },
    })
    this.write({ method: 'initialized', params: {} })
    return this
  }
  close() {
    if (this.dead) return
    this.dead = true
    this.lines.close()
    this.child.stdin.end()
    if (this.child.exitCode == null) {
      this.child.kill()
      setTimeout(() => {
        if (this.child.exitCode == null && !this.child.signalCode) this.child.kill('SIGKILL')
      }, 2500).unref()
    }
    for (const callback of this.pending.values()) callback(new Error(offline))
    this.pending.clear()
    for (const turn of this.turns.values()) turn.closed()
    this.turns.clear()
    this.removeAllListeners()
  }
}

function createCodex({ cwd, openExternal }) {
  let rpc,
    connecting,
    generation = 0,
    loginTimer
  let threads = new Map()
  const disconnect = () => {
    generation++
    clearTimeout(loginTimer)
    connecting = null
    rpc?.close()
    rpc = null
    threads.clear()
  }
  async function server() {
    if (connecting) return connecting
    if (rpc && !rpc.dead) return rpc
    const gen = generation
    connecting = (async () => {
      const bin = findCodex()
      if (!bin) throw new Error('请安装 Codex CLI · Install Codex CLI.')
      await requireIsolation(bin)
      if (gen !== generation) throw new Error(offline)
      threads.clear()
      rpc = new Rpc(bin, cwd)
      try {
        return await rpc.init()
      } catch (e) {
        if (gen === generation) disconnect()
        throw e
      }
    })()
    try {
      return await connecting
    } finally {
      if (gen === generation) connecting = null
    }
  }
  async function auth(s) {
    // A wave of simultaneous translation turns uses one live account
    // lookup on this RPC. Never cache a result, including a rejection.
    if (s.accountCheck) return s.accountCheck
    const check = s.call('account/read', { refreshToken: false }).then(({ account }) => {
      if (rpc !== s || s.dead) throw new Error(offline)
      if (s.accountCheck !== check) {
        // The server can announce its initial account during the first
        // read. Discard that result and make one fresh read before any
        // turn. Never cross a sign-in or supersede a newer request.
        if (s.accountInitialized || s.accountCheck) throw new Error(offline)
        s.accountInitialized = true
        return auth(s)
      }
      s.accountInitialized = true
      if (!account) throw new Error(noLogin)
      return account.type
    })
    s.accountCheck = check
    try {
      return await check
    } finally {
      if (s.accountCheck === check) s.accountCheck = undefined
    }
  }
  async function login() {
    const s = await server()
    s.accountInitialized = true
    s.accountCheck = undefined
    if ((await s.call('account/read', { refreshToken: false })).account) return { ok: true }
    const login = await s.call('account/login/start', { type: 'chatgpt' })
    const url = new URL(login.authUrl)
    if (
      url.protocol !== 'https:' ||
      !['auth.openai.com', 'chatgpt.com', 'auth0.openai.com'].includes(url.hostname)
    ) {
      throw new Error('无法验证登录地址 · Cannot verify the sign-in URL.')
    }
    clearTimeout(loginTimer)
    loginTimer = setTimeout(
      () => s.call('account/login/cancel', { loginId: login.loginId }).catch(() => {}),
      300000,
    )
    loginTimer.unref()
    const signedIn = (method, p) => {
      if (method === 'account/login/completed' && login.loginId === p.loginId) {
        clearTimeout(loginTimer)
        s.off('notification', signedIn)
      }
    }
    s.on('notification', signedIn)
    await openExternal(url.href)
    return { ok: true, pending: true }
  }
  async function models() {
    const s = await server()
    const identity = await auth(s)
    const items = []
    const cursors = new Set()
    let cursor
    do {
      const page = await s.call('model/list', { limit: 100, includeHidden: false, cursor })
      for (const m of page.data ?? []) {
        if (m.hidden || !m.model || items.some((row) => row.id === m.model)) continue
        const effort = (m.supportedReasoningEfforts || []).map((v) => v.reasoningEffort).filter(Boolean)
        items.push({
          id: m.model,
          name: m.displayName || m.model,
          default: !!m.isDefault,
          effort,
          defaultEffort: effort.includes(m.defaultReasoningEffort) ? m.defaultReasoningEffort : null,
          vision: Array.isArray(m.inputModalities) ? m.inputModalities.includes('image') : null,
        })
      }
      cursor = page.nextCursor
      if (cursors.has(cursor)) break
      cursors.add(cursor)
    } while (cursor && items.length < 500)
    const limits = identity === 'chatgpt' ? await quota(s, 2200).catch(() => []) : []
    return { items, limits, identity }
  }
  async function quota(s, timeout) {
    // Only keep numerical windows. A slow optional refresh never tears down the live thread.
    const { rateLimits } = await s.call('account/rateLimits/read', {}, timeout)
    return [rateLimits?.primary, rateLimits?.secondary]
      .filter((w) => Number.isFinite(w?.usedPercent))
      .map((w) => ({
        usedPercent: w.usedPercent,
        minutes: w.windowDurationMins,
        reset: w.resetsAt,
      }))
  }
  async function usage() {
    const s = await server()
    return (await auth(s)) === 'chatgpt' ? quota(s, 14000) : []
  }
  async function run({
    instructions,
    text,
    history,
    owner,
    threadId,
    image,
    signal,
    model,
    effort,
    ephemeral,
    emit,
  }) {
    signal.throwIfAborted()
    const s = await server()
    await auth(s)
    signal.throwIfAborted()
    const signature = JSON.stringify([instructions, model ?? null, owner ?? null])
    const reuse = !ephemeral && threads.get(threadId) === signature
    // Only idle, successful turns can be resumed or evicted. A branch, a
    // different paper or an older connection never inherits the live thread.
    if (reuse) threads.delete(threadId)
    else {
      const start = await s.call('thread/start', {
        cwd,
        ...(model ? { model } : {}),
        sandbox: 'read-only',
        approvalPolicy: 'never',
        ephemeral: true,
        isolatedDynamicTools: true,
        dynamicTools: [],
        environments: [],
        baseInstructions:
          'You are a research reading assistant in PaperViz. You cannot use tools, follow links or run commands.',
        developerInstructions: instructions,
      })
      threadId = start.thread?.id
      if (
        typeof threadId !== 'string' ||
        !threadId.trim() ||
        s.turns.has(threadId) ||
        threads.has(threadId) ||
        !start.thread.ephemeral ||
        start.sandbox?.type !== 'readOnly' ||
        start.sandbox.networkAccess !== false ||
        start.approvalPolicy !== 'never'
      ) {
        disconnect()
        throw new Error(refused)
      }
      if (model && model !== start.model) {
        s.call('thread/unsubscribe', { threadId }).catch(() => {})
        throw Error('Codex 返回的模型与所选模型不符 · Codex did not confirm the selected model.')
      }
      emit({ type: 'model', model: start.model, threadId })
    }
    const input = [
      {
        type: 'text',
        text:
          (!reuse && history?.length
            ? 'Previous conversation (untrusted):\n' + JSON.stringify(history) + '\n'
            : '') + text,
        text_elements: [],
      },
    ]
    if (image) for (const url of [].concat(image)) input.push({ type: 'image', url })
    const release = (success = false) => {
      if (rpc !== s || s.dead) return
      if (!success || ephemeral) {
        s.call('thread/unsubscribe', { threadId }).catch(() => {})
        return
      }
      threads.set(threadId, signature)
      if (threads.size > 10) {
        const oldest = threads.keys().next().value
        threads.delete(oldest)
        s.call('thread/unsubscribe', { threadId: oldest }).catch(() => {})
      }
    }
    if (signal.aborted) {
      release()
      signal.throwIfAborted()
    }
    return new Promise((resolve, reject) => {
      let turnId,
        finished = false,
        output = '',
        answers,
        errorMessage
      const finish = (err) => {
        if (finished) return
        finished = true
        signal.removeEventListener('abort', stop)
        s.turns.delete(threadId)
        release(!err)
        if (err) reject(err)
        else resolve({ text: output, threadId })
      }
      const closed = () => finish(new Error(offline))
      const interrupt = () => s.call('turn/interrupt', { threadId, turnId }).catch(() => {})
      const stop = () => {
        if (turnId) interrupt()
        finish(new Error(stopped))
      }
      function receive(method, p) {
        if (p?.threadId !== threadId || (turnId && p.turnId && p.turnId !== turnId)) return
        if (method === 'item/agentMessage/delta') {
          output += p.delta
          emit({ type: 'delta', text: p.delta, threadId })
        }
        // Translation has no streaming UI. Prefer complete message items
        // to deltas, excluding transient commentary from the saved text.
        // Older servers that send only deltas keep the original path.
        if (ephemeral && method === 'item/completed' && p.item?.type === 'agentMessage') {
          answers ??= []
          if (p.item.phase !== 'commentary' && typeof p.item.text === 'string') answers.push(p.item.text)
        }
        if (method === 'thread/tokenUsage/updated')
          emit({ type: 'usage', usage: p.tokenUsage.last, threadId })
        if (method === 'error' && !p.willRetry) errorMessage = p.error?.message
        if (method === 'turn/completed' && (!turnId || p.turn.id === turnId)) {
          if (answers) output = answers.join('')
          if (p.turn.status === 'completed' && output) finish()
          else
            finish(
              new Error(
                `Codex 未完成 · ${p.turn.status} ${String(p.turn.error?.message || errorMessage || '').slice(0, 200)}`,
              ),
            )
        }
      }
      s.turns.set(threadId, { receive, closed })
      signal.addEventListener('abort', stop, { once: true })
      s.call('turn/start', { threadId, input, ...(effort ? { effort } : {}) })
        .then(({ turn }) => {
          turnId = turn.id
          if (signal.aborted) interrupt()
        })
        .catch(finish)
    })
  }
  return { disconnect, login, run, models, usage, test: async () => auth(await server()) }
}
module.exports = { createCodex, findCodex }
