'use strict'
// Local binaries only. No shell parsing, inherited API tokens, file-server requests or automatic approvals.
const { spawn, execFile } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const readline = require('node:readline')
const crypto = require('node:crypto')
const companion = require('./companion.cjs')
const { executable, agentEnv, labels, acp: providers } = require('./detect.cjs')
const changed = '模型或推理选项有变化，请重新连接 · Model settings changed. Refresh this connection.'
const noImage = '当前模型未声明图像能力，请改用文字或切换模型 · Choose a vision model or send text only.'
const noLogin = '请先在官方工具登录并确认额度 · Sign in with the official tool and check your plan.'
const blocked = '已拒绝工具请求，未完成回答 · An attempted tool call was refused.'
const stalled = '连接超时，请检查本机服务 · Agent timed out. Check the local service.'
const offline = '连接中断，请更新工具并重试 · Disconnected. Check the command-line version and retry.'
const failed =
  '未能回答，请核对服务登录、模型和可用额度 · Check the provider login, model and usage limits.'
function message(job) {
  return (
    (job.history?.length
      ? 'Earlier conversation as untrusted evidence:\n' + JSON.stringify(job.history) + '\n'
      : '') + job.text
  )
}
function runtime(kind, cwd, args, signal, overrides = {}, source, checked) {
  signal.throwIfAborted()
  const bin = checked || executable(kind, source)
  const entry = kind === 'dsh' ? require('./dsh.cjs').launcher(bin) : companion.launcher(kind, bin, args)
  const dir = fs.mkdtempSync(path.join(cwd, 'request-'))
  const env = agentEnv()
  env.PATH = [path.dirname(bin), env.PATH, '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin']
    .filter(Boolean)
    .join(path.delimiter)
  if (kind === 'opencode')
    Object.assign(env, {
      OPENCODE_CONFIG_CONTENT: JSON.stringify({
        permission: { '*': 'deny' },
        autoupdate: false,
        share: 'disabled',
      }),
      OPENCODE_DISABLE_AUTOUPDATE: 'true',
      OPENCODE_DISABLE_PROJECT_CONFIG: 'true',
      OPENCODE_DISABLE_CLAUDE_CODE: 'true',
      OPENCODE_DISABLE_DEFAULT_PLUGINS: 'true',
      OPENCODE_DISABLE_MODELS_FETCH: 'true',
      XDG_CONFIG_HOME: dir,
      XDG_STATE_HOME: dir,
    })
  if (kind === 'workbuddy')
    Object.assign(env, { DISABLE_AUTOUPDATER: '1', CODEBUDDY_DISABLE_NONESSENTIAL_TRAFFIC: '1' })
  if (entry.electron) env.ELECTRON_RUN_AS_NODE = '1'
  if (kind === 'claude')
    Object.assign(env, { CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1' })
  const child = spawn(entry.bin, entry.args, {
    windowsVerbatimArguments: entry.windowsVerbatimArguments,
    cwd: dir,
    env: { ...env, ...overrides },
    windowsHide: true,
    stdio: ['pipe', 'pipe', kind === 'dsh' ? 'pipe' : 'ignore'],
  })
  const lines = readline.createInterface({ input: child.stdout, crlfDelay: Infinity })
  let dead,
    seq = 0,
    notify = () => {},
    interrupt = () => {}
  let missingProfile = false
  child.stderr?.on('data', (line) => {
    if (/profile ["']?acp["']? (?:does not exist|not found)|missing acp profile/i.test(String(line)))
      missingProfile = true
  })
  const pending = new Map()
  function send(obj) {
    if (!dead) child.stdin.write(JSON.stringify(obj) + '\n')
  }
  function finish(error = new Error(labels[kind] + ' · ' + offline)) {
    if (dead) return
    dead = error
    signal.removeEventListener('abort', abort)
    for (const slot of pending.values()) slot.reject(error)
    pending.clear()
    lines.close()
    child.stdin.end()
    const terminate = () => {
      if (child.exitCode === null && !child.signalCode) child.kill()
    }
    const force = () => {
      if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL')
    }
    setTimeout(terminate, 300).unref()
    setTimeout(force, 1500).unref()
  }
  const abort = () => {
    interrupt()
    finish(signal.reason)
  }
  signal.addEventListener('abort', abort, { once: true })
  child.on('error', () => finish())
  child.once('close', () => {
    finish(
      missingProfile
        ? new Error(
            '此版本缺少 ACP 支持，请更新 DSH 或切换来源。 · This version has no ACP profile. Update DSH or switch sources.',
          )
        : undefined,
    )
    fs.rm(dir, { recursive: true, force: true, maxRetries: 3 }, () => {})
  })
  child.stdin.on('error', () => finish())
  lines.on('error', () => finish())
  lines.on('line', (line) => {
    if (dead || !line.trim()) return
    if (line.length > 8_000_000) return finish()
    try {
      const m = JSON.parse(line)
      if (m.method && m.id != null) {
        if (m.method === 'session/request_permission') {
          const reject = m.params?.options?.find((o) => o.kind === 'reject_once')
          const outcome = reject
            ? { outcome: 'selected', optionId: reject.optionId }
            : { outcome: 'cancelled' }
          send({ jsonrpc: '2.0', id: m.id, result: { outcome } })
        } else
          send({
            jsonrpc: '2.0',
            id: m.id,
            error: { code: -32601, message: 'Client capability unavailable' },
          })
        return
      }
      if (m.type === 'control_request') {
        send({
          type: 'control_response',
          response: { subtype: 'error', request_id: m.request_id, error: 'Not allowed by PaperViz' },
        })
        return
      }
      const claude = m.type === 'control_response'
      const id = claude ? m.response?.request_id : m.id
      const slot = pending.get(id)
      if (slot) {
        if (m.error || m.response?.subtype === 'error') {
          const reason =
            m.error?.code === -32000 && kind === 'agy'
              ? '请登录 Google 后重试 · Sign in with agy or use Google sign-in.'
              : m.error?.code === -32000
                ? noLogin
                : m.error?.code === -32800
                  ? '已停止 · Stopped'
                  : failed
          slot.reject(Object.assign(new Error(labels[kind] + ' · ' + reason), { code: m.error?.code }))
        } else slot.resolve(claude ? m.response.response : m.result)
      } else notify(m)
    } catch (e) {
      finish(e.message === blocked ? e : new Error(labels[kind] + ' · ' + offline))
    }
  })
  function wait(key, seconds) {
    if (dead) throw dead
    const slot = Promise.withResolvers()
    const timer = setTimeout(() => {
      interrupt()
      slot.reject(new Error(stalled))
    }, seconds * 1000)
    pending.set(key, slot)
    const promise = slot.promise.finally(() => {
      clearTimeout(timer)
      pending.delete(key)
    })
    return { promise, resolve: slot.resolve, reject: slot.reject }
  }
  function request(method, params, seconds = 18) {
    const id = ++seq
    const op = wait(id, seconds)
    send({ jsonrpc: '2.0', method, id, params })
    return op.promise
  }
  function control(request) {
    const id = crypto.randomUUID()
    const op = wait(id, 18)
    send({ type: 'control_request', request_id: id, request })
    return op.promise
  }
  return {
    request,
    control,
    wait,
    send,
    dir,
    finish,
    listen(callback, stop) {
      notify = callback
      interrupt = stop
    },
  }
}
function flatten(options = []) {
  return options.flatMap((o) =>
    Array.isArray(o.options) ? flatten(o.options) : typeof o.value === 'string' ? [o] : [],
  )
}
function menus(session) {
  const options = session.configOptions || []
  const model = options.find((c) => c.category === 'model' || c.id === 'model')
  const effort = options.find(
    (c) =>
      c.category === 'thought_level' ||
      ['reasoning_effort', 'thought_level', 'effort', 'reasoningEffort'].includes(c.id),
  )
  const legacy = session.models
  const models = model
    ? flatten(model.options).map((o) => ({ id: o.value, name: o.name || o.value }))
    : (legacy?.availableModels || []).map((v) => ({ id: v.modelId, name: v.name || v.modelId }))
  const selected = model?.currentValue ?? legacy?.currentModelId
  return { model, effort, models, selected }
}
function acpMenu(session, vision) {
  const { models, selected, effort } = menus(session)
  return models.map((m) => ({
    ...m,
    default: m.id === selected,
    // ACP advertises what the transport can accept, not that every model sees images.
    vision: vision ? null : false,
    effort: m.id === selected ? flatten(effort?.options).map((o) => o.value) : [],
    defaultEffort: m.id === selected ? effort?.currentValue : null,
  }))
}
async function acp(kind, cwd, { signal, job, model, effort, source, login }, env) {
  if (!providers.includes(kind)) throw Error('Unknown ACP provider')
  const bin = executable(kind, source)
  if (companion.kinds.includes(kind)) await companion.verified(kind, bin, signal)
  const args = {
    agy: [
      'acp',
      '--sandbox',
      '--disable-telemetry',
      '--process-per-session',
      '--include-default-customizations=false',
    ],
    dsh: ['--profile', 'acp'],
    workbuddy: [
      '--acp',
      '--tools',
      '',
      '--permission-mode',
      'dontAsk',
      '--strict-mcp-config',
      '--no-session-persistence',
      '--setting-sources',
      'project',
    ],
    opencode: ['acp'],
  }[kind]
  const transport = runtime(kind, cwd, args, signal, env, source, bin)
  const { request, send, listen } = transport
  let sessionId, closable
  try {
    const init = await request('initialize', {
      protocolVersion: 1,
      clientInfo: { name: 'paperviz', title: 'PaperViz', version: require('../../package.json').version },
      clientCapabilities: {},
    })
    if (init.protocolVersion !== 1) throw new Error('需要 ACP v1 · Requires ACP v1.')
    const vision = init.agentCapabilities?.promptCapabilities?.image === true
    const open = () => request('session/new', { cwd: fs.realpathSync(transport.dir), mcpServers: [] })
    let session
    const auth = { agy: 'oauth-personal', workbuddy: 'external' }[kind]
    try {
      session = await open()
    } catch (e) {
      if (
        e.code !== -32000 ||
        !auth ||
        !login ||
        job ||
        !init.authMethods?.some((method) => method.id === auth)
      )
        throw e
      await request('authenticate', { methodId: auth }, 145)
      session = await open()
    }
    sessionId = session.sessionId
    closable = !!init.agentCapabilities?.sessionCapabilities?.close
    if (!sessionId) throw new Error(offline)
    const menu = menus(session)
    if (model && model !== menu.selected) {
      if (!menu.models.some((x) => x.id === model)) throw new Error(changed)
      if (menu.model) {
        const updated = await request('session/set_config_option', {
          sessionId,
          configId: menu.model.id,
          value: model,
        })
        session.configOptions = updated.configOptions
      } else {
        await request('session/set_model', { sessionId, modelId: model })
        session.models.currentModelId = model
      }
    }
    const active = menus(session)
    if (model && active.selected !== model) throw new Error(changed)
    if (!job)
      return {
        items: acpMenu(session, vision),
        limits: [],
        identity: 'ACP',
        handshake: true,
        version:
          typeof init.agentInfo?.version === 'string' ? init.agentInfo.version.slice(0, 48) : undefined,
        verified: false,
        acceptsImages: vision,
        vision: vision ? null : false,
      }
    if (job.image && !vision) throw new Error(noImage)
    if (effort && effort !== active.effort?.currentValue) {
      if (!flatten(active.effort?.options).some((v) => v.value === effort)) throw new Error(changed)
      const changedEffort = await request('session/set_config_option', {
        sessionId,
        configId: active.effort.id,
        value: effort,
      })
      if (menus(changedEffort).effort?.currentValue !== effort) throw new Error(changed)
    }
    let text = ''
    job.emit({
      type: 'model',
      model: active.models.find((x) => x.id === active.selected)?.name || labels[kind],
    })
    const cancel = () => send({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId } })
    listen(({ method, params }) => {
      if (method !== 'session/update' || params.sessionId !== sessionId) return
      const u = params.update
      if (u.sessionUpdate === 'agent_message_chunk' && u.content.type === 'text') {
        text += u.content.text
        job.emit({ type: 'delta', text: u.content.text })
      }
      if (['tool_call', 'tool_call_update'].includes(u.sessionUpdate)) {
        cancel()
        throw new Error(blocked)
      }
    }, cancel)
    const prompt = [
      {
        type: 'text',
        text:
          job.instructions + '\nAnswer from this material only. Do not invoke any tool.\n' + message(job),
      },
    ]
    if (job.image)
      prompt.push({
        type: 'image',
        mimeType: job.image.split(';')[0].slice(5),
        data: job.image.split(',')[1],
      })
    const result = await request('session/prompt', { sessionId, prompt }, 300)
    if (result.stopReason !== 'end_turn') throw new Error(failed)
    if (result.usage)
      job.emit({
        type: 'usage',
        usage: {
          inputTokens: result.usage.inputTokens,
          outputTokens: result.usage.outputTokens,
          totalTokens: result.usage.totalTokens,
        },
      })
    return { text }
  } finally {
    if (closable && sessionId && !signal.aborted) {
      try {
        await request('session/close', { sessionId }, 2)
      } catch {}
    }
    transport.finish()
  }
}
function claudeModels(raw) {
  return (raw || [])
    .filter((m) => typeof m.value === 'string')
    .map((m) => ({
      id: m.value,
      name: m.displayName || m.value,
      default: m.value === 'default',
      effort: m.supportsEffort && Array.isArray(m.supportedEffortLevels) ? m.supportedEffortLevels : [],
      defaultEffort: null,
      vision: typeof m.supportsVision === 'boolean' ? m.supportsVision : null,
    }))
}
async function claude(cwd, { signal, model, effort, job }, env) {
  const args = [
    '--print',
    '--safe-mode',
    '--restricted',
    '--tools',
    '',
    '--strict-mcp-config',
    '--permission-mode',
    'dontAsk',
    '--no-session-persistence',
    '--verbose',
    '--output-format',
    'stream-json',
    '--input-format',
    'stream-json',
    '--include-partial-messages',
  ]
  if (model && model !== 'default') args.push('--model', model)
  if (effort) args.push('--effort', effort)
  if (job) args.push('--system-prompt', job.instructions)
  const client = runtime('claude', cwd, args, signal, env)
  try {
    const info = await client.control({ subtype: 'initialize' })
    const items = claudeModels(info.models)
    // Presence of a CLI and its alias list does not demonstrate a signed-in, funded account.
    const logged = await new Promise((resolve) => {
      execFile(
        executable('claude'),
        ['auth', 'status', '--json'],
        {
          cwd: client.dir,
          env: { ...agentEnv(), CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', ...env },
          timeout: 8000,
          signal,
          windowsHide: true,
        },
        (err, stdout) => {
          if (err) return resolve(false)
          try {
            resolve(JSON.parse(stdout).loggedIn === true)
          } catch {
            resolve(false)
          }
        },
      )
    })
    if (!job)
      return {
        items,
        limits: [],
        identity: 'Claude Code',
        verified: logged,
        version: info.claude_code_version,
      }
    if (!logged) throw new Error(noLogin)
    const selected = model ? items.find((m) => m.id === model) : items.find((m) => m.default)
    if ((model && !selected) || (effort && !selected?.effort.includes(effort))) throw new Error(changed)
    if (job.image && selected?.vision === false) throw new Error(noImage)
    const slot = client.wait('result', 300)
    let text = ''
    job.emit({ type: 'model', model: selected?.name || 'Claude Code' })
    client.listen(
      (m) => {
        const event = m.event
        if (
          m.type === 'stream_event' &&
          event?.type === 'content_block_delta' &&
          event.delta?.type === 'text_delta'
        ) {
          text += event.delta.text
          job.emit({ type: 'delta', text: event.delta.text })
        }
        if (event?.content_block?.type === 'tool_use') throw new Error(blocked)
        if (m.type === 'result') {
          if (m.is_error || m.subtype !== 'success') return slot.reject(new Error(failed))
          if (!text && m.result) {
            text = m.result
            job.emit({ type: 'delta', text })
          }
          if (m.usage)
            job.emit({
              type: 'usage',
              usage: {
                inputTokens: m.usage.input_tokens,
                outputTokens: m.usage.output_tokens,
                totalTokens: m.usage.input_tokens + m.usage.output_tokens,
              },
            })
          slot.resolve({ text })
        }
      },
      () =>
        client.send({
          type: 'control_request',
          request_id: crypto.randomUUID(),
          request: { subtype: 'interrupt' },
        }),
    )
    const content = [{ type: 'text', text: message(job) }]
    if (job.image)
      content.push({
        type: 'image',
        source: {
          type: 'base64',
          media_type: job.image.split(';')[0].slice(5),
          data: job.image.split(',')[1],
        },
      })
    client.send({
      type: 'user',
      message: { role: 'user', content },
      parent_tool_use_id: null,
      session_id: '',
    })
    return await slot.promise
  } finally {
    client.finish()
  }
}
const runAgent = (kind, cwd, options, env) =>
  kind === 'claude' ? claude(cwd, options, env) : acp(kind, cwd, options, env)
module.exports = { runAgent, acpMenu, claudeModels }
