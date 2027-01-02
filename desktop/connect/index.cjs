'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { bridge, createAgent } = require('./agent.cjs')
const { createVault } = require('./vault.cjs')
const { createMirror } = require('./mirror.cjs')
const { discoverLibraries } = require('./libraries.cjs')
const { createWorkspace, layouts } = require('./workspace.cjs')
const { createCollections, restoreCollection } = require('./zotero-collections.cjs')
const { createZotero } = require('./zotero.cjs')
const { createReferences } = require('./zotero-references.cjs')
const {
  detect,
  routes,
  native,
  acp,
  agyInventory,
  dshInventory,
  companionInventory,
} = require('./detect.cjs')
const { configure, defaults, createAI } = require('./ai.cjs')
const { inspectPair } = require('./compare.cjs')
const { restoreBindings, restoreLimits } = require('./session-route.cjs')

function atomic(file, bytes) {
  const temporary = file + '.' + randomUUID() + '.tmp'
  try {
    fs.writeFileSync(temporary, bytes, { mode: 0o600, flag: 'wx', flush: true })
    fs.renameSync(temporary, file)
  } finally {
    fs.rmSync(temporary, { force: true })
  }
}

function create({ dir, electron, send, agent, store, zoteroRequest, defaultsOnly = false }) {
  const root = path.join(dir, 'connections')
  const cwd = path.join(root, 'isolated')
  fs.mkdirSync(root, { recursive: true, mode: 0o700 })
  fs.mkdirSync(cwd, { recursive: true, mode: 0o700 })
  const file = path.join(root, 'providers.json')
  let state = { ...structuredClone(defaults), agentScope: 'selection' },
    closed = false,
    issue = ''
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (
      !saved ||
      typeof saved !== 'object' ||
      Array.isArray(saved) ||
      ['linked', 'agent'].some((k) => k in saved && typeof saved[k] !== 'boolean') ||
      ['vault', 'note'].some((k) => k in saved && typeof saved[k] !== 'string') ||
      ['api', 'local'].some(
        (k) =>
          k in saved &&
          (!saved[k] ||
            typeof saved[k].model !== 'string' ||
            typeof saved[k].base !== 'string' ||
            'key' in saved),
      )
    )
      throw new Error('Invalid connection settings.')
    // An unavailable service never hands its default or grants to another.
    const providers = [...native, 'api', 'local']
    const unassigned = []
    for (const key of ['provider', 'translation']) {
      if (typeof saved[key] === 'string' && !providers.includes(saved[key])) {
        unassigned.push(key)
        delete saved[key]
      }
    }
    for (const section of ['choices', 'translationChoices', 'purposeLimits', 'bindings']) {
      const options = saved[section]
      if (options && typeof options === 'object' && !Array.isArray(options)) {
        for (const name of Object.keys(options)) if (!providers.includes(name)) delete options[name]
      }
    }
    if (!saved.dshSource && saved.choices?.dsh?.enabled) saved.dshSource = 'legacy'
    const validated = configure(state, saved)
    for (const key of unassigned) validated[key] = ''
    validated.bindings = restoreBindings(saved.bindings)
    validated.purposeLimits = restoreLimits(saved.purposeLimits)
    // Preserve active v1 automation. A disabled or unknown configuration
    // does not grant library-wide access when first enabled after upgrade.
    validated.agentScope =
      saved.agentScope === 'library' || (saved.agentScope === undefined && saved.agent === true)
        ? 'library'
        : 'selection'
    if (typeof saved.api?.secret === 'string') validated.api.secret = saved.api.secret
    const mirror =
      /^[a-f0-9]{64}$/.test(saved.mirror?.key) && typeof saved.mirror?.zh === 'boolean'
        ? {
            key: saved.mirror.key,
            zh: saved.mirror.zh,
            ...(/^[\da-f-]{36}$/.test(saved.mirror.managed) && { managed: saved.mirror.managed }),
            ...(layouts.includes(saved.mirror.layout) && { layout: saved.mirror.layout }),
          }
        : null
    const referenceWatch =
      /^[0-9a-f]{64}$/.test(saved.referenceWatch?.library) &&
      typeof saved.referenceWatch?.server === 'string' &&
      /^[a-zA-Z0-9_-]{1,128}$/.test(saved.referenceWatch.server)
        ? { library: saved.referenceWatch.library, server: saved.referenceWatch.server }
        : null
    state = {
      ...validated,
      vault: saved.vault || '',
      note: saved.note || '',
      mirror,
      referenceWatch,
      collection: restoreCollection(saved.collection),
    }
  } catch (e) {
    if (e.code !== 'ENOENT') issue = '配置损坏，请检查备份 · Configuration unreadable. Check backups.'
  }
  function set(partial) {
    if (closed) throw new Error('已关闭 · Closed')
    const next = { ...state, ...partial }
    if (issue && fs.existsSync(file))
      fs.copyFileSync(file, file + '.' + randomUUID() + '.bak', fs.constants.COPYFILE_EXCL)
    atomic(file, JSON.stringify(next))
    issue = ''
    state = next
  }
  const googleRuntime = require('./google-runtime.cjs')
  googleRuntime.location(root)
  const companion = require('./companion.cjs')
  companion.location(root)
  const dsh = require('./dsh.cjs')
  const dshPath = path.join(root, 'dsh-application.json')
  dsh.additional(undefined)
  try {
    const selected = JSON.parse(fs.readFileSync(dshPath, 'utf8'))
    if (typeof selected === 'string' && path.isAbsolute(selected) && !/^[\\/]{2}/.test(selected))
      dsh.additional(selected)
  } catch {}
  if (defaultsOnly) {
    // Reuse the same validated grants and purpose restrictions as the reader.
    // No workers, account queries, token decryption or provider requests.
    const installed = detect(state.dshSource, state.agySource, state)
    const current = createAI({ cwd, electron, config: () => state }).describe(state)
    const label = (s) => (typeof s === 'string' && /^[\p{L}\p{N}._/+(): -]{1,96}$/u.test(s) ? s : '')
    const selected = (route) => {
      if (!route.ready || (native.includes(route.provider) && !installed[route.provider])) return null
      return { provider: route.providerLabel, model: label(route.model), effort: label(route.effort) }
    }
    return { translation: selected(current.translationRoute), chat: selected(current) }
  }
  let installer
  const config = () => state
  const mirror = createMirror({ store, root, config, set, send })
  const vault = createVault({
    config,
    set: (data) => {
      set(data)
      if ('vault' in data) {
        workspace.reset()
        mirror.stop()
      }
    },
    electron,
  })
  const workspace = createWorkspace({ dir, store, electron, config, mirror, vault })
  const linked = (id) => mirror.changed('patch', { id, patch: { metadata: { zotero: true } } })
  const collections = createCollections({
    request: zoteroRequest,
    config,
    set,
    electron,
    store,
    changed: linked,
  })
  const zotero = createZotero({ electron, request: zoteroRequest })
  const references = createReferences({
    store,
    client: zotero,
    config,
    set,
    send,
    changed: linked,
  })
  let sync
  function synchronization() {
    return (sync ??= require('./zotero-sync.cjs').createSync({
      root,
      config,
      electron,
      store,
      collections,
      send,
      request: zoteroRequest,
      notify(id) {
        if (!id) return mirror.changed('setting', { key: 'folders' })
        references.invalidate(id)
        if (store.item(id)?.deleted && agent)
          Promise.resolve(agent('revokeSelection', { paper: id })).catch(() => {})
        linked(id)
      },
    }))
  }
  if (state.collection && fs.existsSync(path.join(root, 'zotero-sync.json'))) synchronization()
  const ai = createAI({
    store,
    electron,
    cwd,
    config,
    send: (event) => {
      if (!closed) send(event)
    },
  })
  const client = bridge(
    root,
    (op, data) => agent(op, data, state.agentScope),
    atomic,
    electron.app?.hasSingleInstanceLock?.() === true,
  )
  const ready = state.agent
    ? client.start().catch(() => {
        issue = '代理启动失败，请重新启用 · Agent startup failed. Re-enable the connection.'
      })
    : Promise.resolve()

  function status() {
    const { vault, note, provider, translation, api, local, linked } = state
    const { command, cli } = client.setup()
    const installed = detect(state.dshSource, state.agySource, state)
    const status = ai.describe(state)
    for (const name of native) if (!installed[name]) status.routes[name].ready = false
    if (native.includes(provider) && !installed[provider]) status.ready = false
    if (native.includes(translation) && !installed[translation]) {
      status.translationRoute.ready = false
      status.translationReady = false
    }
    return {
      vault,
      note,
      mirror: mirror.enabled(),
      workspaceLayout: state.mirror?.layout || '',
      manageNotes: !!state.mirror?.managed,
      collection: state.collection || null,
      mirrorLanguage: mirror.enabled() ? (state.mirror.zh ? 'zh' : 'en') : null,
      provider,
      translation,
      api: {
        base: api.base,
        model: api.model,
        hasKey: !!api.secret,
        ...(api.protocol === 'anthropic' && { protocol: api.protocol }),
      },
      local: {
        base: local.base,
        model: local.model,
        ...(local.protocol === 'anthropic' && { protocol: local.protocol }),
      },
      linked,
      codex: installed.codex,
      installed,
      ...status,
      agent: client.active(),
      agentScope: state.agentScope,
      command,
      cli,
      issue,
    }
  }
  async function update(data) {
    const snapshot = state
    for (const kind of acp) {
      const key = kind + 'Source'
      if (data[key] !== undefined) throw Error('Use the source picker')
      if (data.choices?.[kind]?.enabled) {
        const found = detect(state.dshSource, state.agySource, state)
        if (!found[kind] && companion.kinds.includes(kind)) throw Error('请重新检测 · Check again')
        if (found[kind]) data = { ...data, [key]: found[key] }
      }
    }
    const next = configure(snapshot, data, electron.safeStorage)
    // Older files keep the endpoint's model as the source of truth. A new
    // save must never silently pair one model's effort with another ID.
    for (const name of ['api', 'local']) {
      const selected = data.choices?.[name]?.model
      if (selected !== undefined && selected !== next[name].model)
        throw Error('模型选择不一致，请重试 · Model selections disagree. Retry.')
    }
    if (data.agentScope !== undefined) {
      if (!['library', 'selection'].includes(data.agentScope)) throw Error('Invalid agent scope.')
      next.agentScope = data.agentScope
    }
    const revoke = data.agent === false
    const started = !client.active() && next.agent
    if (started) await client.start(() => !closed && state === snapshot)
    try {
      if (started && snapshot !== state)
        throw new Error('连接设置已更新，请重试 · Connection settings changed. Retry.')
      set({
        ...next,
        vault: state.vault,
        note: state.note,
        mirror: state.mirror,
        referenceWatch: state.referenceWatch,
        collection: state.collection,
      })
    } catch (e) {
      if (started) client.close()
      throw e
    }
    if (!state.agent) client.close()
    // Do this immediately after the atomic save, before any asynchronous
    // bridge work. An old request or model probe belongs to the old grant.
    for (const name of ['api', 'local']) {
      if (snapshot.bindings?.[name] !== next.bindings[name]) ai.disconnect(name, next)
    }
    for (const name of native) {
      const revoked =
        name === 'codex'
          ? data.linked === false
          : snapshot.choices[name]?.enabled && !next.choices[name]?.enabled
      if (revoked) ai.disconnect(name)
    }
    if (revoke && agent) await agent('revokeSelection', {})
    return status()
  }
  async function disconnect(provider) {
    switch (provider) {
      case 'codex':
        return update({ linked: false, choices: { codex: null } })
      case 'workbuddy':
      case 'opencode':
      case 'claude':
      case 'agy':
      case 'dsh':
        ai.disconnect(provider)
        return update({ choices: { [provider]: null } })
      case 'agent':
        return update({ agent: false })
      case 'vault':
        workspace.reset()
        vault.reset()
        set({ vault: '', note: '', mirror: null })
        mirror.stop()
        break
      case 'api':
      case 'local':
        ai.disconnect(provider)
        return update({
          [provider]: { ...defaults[provider], ...(provider === 'api' ? { key: '' } : {}) },
          choices: { [provider]: null },
        })
      case 'collection':
        sync?.stop()
        collections.disconnect()
        break
      case 'zotero':
        references.disable()
        break
      default:
        throw new Error('没有该连接 · Unknown connection.')
    }
    return status()
  }
  async function invoke(op, data = {}) {
    await ready
    if (closed) throw new Error('已关闭 · Closed')
    switch (op) {
      case 'connect.status':
        return status()
      case 'connect.agentRefresh':
        await dsh.refresh()
        return status()
      case 'connect.dshApplication': {
        const result = await electron.dialog.showOpenDialog({
          title: '选择 DSH 桌面应用 · Choose DSH Desktop',
          properties: ['openFile', 'dontAddToRecent'],
          filters: [{ name: 'DSH', extensions: process.platform === 'win32' ? ['exe'] : ['app'] }],
        })
        if (result.canceled || closed || result.filePaths.length !== 1) return null
        const chosen = result.filePaths[0]
        const app = process.platform === 'win32' ? path.dirname(chosen) : chosen
        if (!path.isAbsolute(app) || /^[\\/]{2}/.test(app))
          throw Error('请选择本机应用 · Choose a local app')
        const item = dsh.discover([], { apps: [app] }).items[0]
        if (!item) throw Error('此应用没有可用的 DSH 入口 · No DSH entry in this app.')
        atomic(dshPath, JSON.stringify(app))
        dsh.additional(app)
        return invoke('connect.agentSource', { kind: 'dsh', id: item.id })
      }
      case 'connect.cancelComponent':
      case 'connect.stopGoogle':
        installer?.abort()
        ai.cancelProbe(data?.provider === 'workbuddy' ? 'workbuddy' : 'agy')
        return true
      case 'connect.installComponent':
      case 'connect.installGoogle': {
        const kind = op === 'connect.installGoogle' ? 'agy' : data.provider
        if (!['agy', 'workbuddy'].includes(kind)) throw Error('Unknown component')
        const brand = { agy: 'Google', workbuddy: 'CodeBuddy' }[kind]
        if (installer || !data.allow || data.allow !== true)
          throw Error('请确认下载 · Confirm the download first.')
        const controller = (installer = new AbortController())
        try {
          const zh = data.zh === true
          const answer = await electron.dialog.showMessageBox({
            type: 'question',
            title: { agy: 'Google Antigravity', workbuddy: 'WorkBuddy' }[kind],
            cancelId: 1,
            defaultId: 0,
            message: zh
              ? '下载 ' + brand + ' 官方连接组件？'
              : 'Download the official ' + brand + ' component?',
            detail: zh
              ? '仅供 PaperViz 使用，无需更改系统设置。'
              : 'Only for PaperViz. Your system settings stay unchanged.',
            buttons: zh ? ['下载并连接', '取消'] : ['Download and connect', 'Cancel'],
          })
          if (answer.response !== 0 || closed || controller.signal.aborted) return null
          const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(240000)])
          if (kind === 'agy') await googleRuntime.install(root, signal)
          else await companion.install(kind, signal)
          if (closed || controller.signal.aborted) return null
          const item = (kind === 'agy' ? agyInventory() : companionInventory(kind)).items.find(
            (i) => i.source === 'managed',
          )
          if (!item) throw Error('请重新检测 · Check again')
          return invoke('connect.agentSource', { kind, id: item.id })
        } finally {
          installer = null
        }
      }
      case 'connect.openAntigravity': {
        const { desktop } = agyInventory()
        if (!desktop || (await electron.shell.openPath(desktop)))
          throw Error('未能打开 Antigravity 桌面版 · Could not open Antigravity Desktop.')
        return true
      }
      case 'connect.agentSource': {
        const { kind, id } = data
        const inventory =
          kind === 'dsh'
            ? dshInventory()
            : kind === 'agy'
              ? agyInventory()
              : companion.kinds.includes(kind)
                ? companionInventory(kind)
                : null
        const entry = inventory?.items.find((i) => i.id === id)
        if (!entry) throw Error('请重新检测 · Check again')
        const key = kind + 'Source'
        if (entry.id !== state[key]) {
          const choices = { ...state.choices }
          if (choices[kind]) choices[kind] = { ...choices[kind], enabled: false }
          set({ [key]: entry.id, choices, bindings: { ...state.bindings, [kind]: randomUUID() } })
          ai.disconnect(kind)
        }
        return status()
      }
      case 'connect.discover':
        return detect(state.dshSource, state.agySource, state)
      case 'connect.usage':
        return ai.usage()
      case 'connect.models':
        return ai.models(data.provider, data)
      case 'connect.save':
        return update(data)
      case 'connect.disconnect':
        return disconnect(data.provider)
      case 'connect.test': {
        const kind = data.provider
        const target = { zotero, vault, agent: client }[kind]
        if (target?.test) return { ok: true, detail: await target.test() }
        if (![...native, 'api', 'local'].includes(kind)) throw new Error('没有该连接 · Unknown connection.')
        return { ok: true, detail: await ai.test(kind) }
      }
      case 'connect.share':
        return agent('shareSelection', data)
      case 'connect.selectionStatus':
        return agent('selectionStatus')
      case 'connect.shareContext':
        return agent('shareContext', data)
      case 'connect.clearSelection':
        return agent('revokeSelection')
      case 'connect.setup':
        return client.setup()
      case 'connect.install':
        if (!Object.hasOwn(routes, data.provider || 'codex')) throw new Error('Unknown guide.')
        await electron.shell.openExternal(routes[data.provider || 'codex'])
        return status()
      case 'connect.login':
        return ai.login()
      case 'connect.compare':
        return inspectPair(store, data)
      case 'connect.ask':
        return ai.start(data)
      case 'connect.stop':
        return ai.stop(data.id)
      case 'connect.translate':
        return ai.start(data, true)
      case 'connect.libraries':
        return discoverLibraries({ electron, dir })
      case 'connect.workspacePlans':
        return workspace.plans()
      case 'connect.workspaceEnable':
        await workspace.enable(data)
        return status()
      case 'connect.workspaceCancel':
        return workspace.cancel(data)
      case 'connect.workspaceReveal':
        return workspace.reveal()
      case 'connect.vault': {
        const paths = data.candidate ? (await discoverLibraries({ electron, dir })).vaults : []
        await vault.selectVault(paths.includes(data.candidate) ? data.candidate : undefined)
        return status()
      }
      case 'connect.mirrorEnable':
        workspace.reset()
        await mirror.enable(data)
        return status()
      case 'connect.mirrorDisable':
        workspace.reset()
        set({ mirror: null })
        mirror.stop()
        return status()
      case 'connect.mirrorPaper':
        return mirror.paperStatus(data.paper)
      case 'connect.mirrorSummary':
        return mirror.summary()
      case 'connect.mirrorStatus':
        return mirror.overview()
      case 'connect.mirrorSync':
        return mirror.sync()
      case 'connect.mirrorAdditions':
        if (!data.vault || state.vault !== data.vault) throw Error('Vault changed.')
        return mirror.request('additions', { paper: data.paper, note: data.note })
      case 'connect.mirrorReview':
        return mirror.request('review', { paper: data.paper })
      case 'connect.mirrorRecover':
        if (data.confirm !== true) throw Error('Approval required.')
        return mirror.request('recover', { paper: data.paper })
      case 'connect.mirrorVersion':
        return mirror.request('version', { paper: data.paper, prior: data.prior })
      case 'connect.mirrorTake': {
        if (!state.mirror?.managed || !data.approval || data.confirm !== true)
          throw Error('请先授权 · Authorize first.')
        const grant = state.mirror.managed
        const latest = await mirror.request('review', { paper: data.paper })
        const patch = latest.take
        {
          if (
            !patch ||
            !latest.approval ||
            closed ||
            grant !== state.mirror?.managed ||
            ['note', 'signature', 'prior'].some((k) => latest.approval[k] !== data.approval[k])
          )
            throw Error('内容已变，请重新核对 · Review again.')
          const current = store.db
            .prepare("SELECT value FROM records WHERE paper=? AND kind='note' AND id=?")
            .get(data.paper, patch.id)
          if (!current || store.item(data.paper)?.deleted)
            throw Error('内容已变，请重新核对 · Review again.')
          const value = JSON.parse(current.value)
          if (value.html !== patch.before || value.deletedAt || value.archived)
            throw Error('内容已变，请重新核对 · Review again.')
          store.tx(() => {
            store.save(data.paper, 'revision', randomUUID(), {
              ...value,
              note: patch.id,
              createdAt: Date.now(),
            })
            store.save(data.paper, 'note', patch.id, { ...value, html: patch.after, updatedAt: Date.now() })
          })
          changed('save', { paper: data.paper, kind: 'note', id: patch.id })
        }
        const updated = await mirror.request('review', { paper: data.paper })
        if (
          !updated.approval ||
          updated.approval.prior !== latest.approval.prior ||
          updated.managed?.replaceAll('\r\n', '\n') !== updated.proposed
        )
          return { state: 'conflict' }
        return mirror.request('resolve', { paper: data.paper, approval: updated.approval })
      }
      case 'connect.mirrorResolve':
        return mirror.request('resolve', { paper: data.paper, approval: data.approval })
      case 'connect.note':
        await vault.selectNote(data)
        return status()
      case 'connect.preview':
        return vault.preview(data)
      case 'connect.write':
        return vault.write(data)
      case 'connect.obsidian':
        return vault.open(data)
      case 'connect.zoteroLinks':
        return references.overview(data)
      case 'connect.zoteroDetail':
        return references.detail(data)
      case 'connect.zoteroCheck':
        return references.check(data)
      case 'connect.zoteroVerify':
        return references.verify(data)
      case 'connect.zoteroAlternatives':
        return references.alternatives(data)
      case 'connect.zoteroApply':
        return references.apply(data)
      case 'connect.zoteroWatch':
        return references.enable(data)
      case 'connect.zoteroSync':
        return synchronization().invoke(data)
      case 'connect.collectionPlan':
        return collections.plan()
      case 'connect.collectionConnect':
        await collections.connect(data)
        sync?.stop()
        return status()
      case 'connect.collectionCancel':
        return collections.cancel(data)
      case 'connect.collectionVerify':
        await collections.verify()
        return status()
      case 'connect.collectionAdd':
        return collections.add(data)
      case 'connect.collectionOpen':
        await collections.open()
        return status()
      case 'connect.zotero': {
        const collection = data.collection ? await collections.verify() : null
        if (collection && collection.key !== data.collection) throw Error('集合已变 · Collection changed.')
        return zotero.search(data, collection)
      }
      case 'connect.attachments':
        return zotero.attachments(data)
      case 'connect.attachment':
        return references.importable(await zotero.attachment(data))
      case 'connect.backlink':
        return references.backlink(data)
      default:
        throw new Error('未知操作 · Unknown connection action.')
    }
  }
  function close() {
    closed = true
    installer?.abort()
    workspace.reset()
    sync?.close()
    collections.reset()
    references.close()
    mirror.stop()
    ai.disconnect()
    vault.reset()
    client.close()
  }
  function changed(op, data, result) {
    sync?.changed(op, data)
    if (op === 'records' && data.reader === true) references.opened(data.id)
    if (op === 'restore') references.reset()
    if (op === 'connect.attachment' && result?.id) references.invalidate(result.id)
    if (op === 'patch' && data.patch?.metadata?.zotero !== undefined) references.invalidate(data.id)
    if (
      op === 'purge' ||
      (op === 'organize' && data.action === 'trash') ||
      (op === 'patch' && data.patch?.deleted)
    )
      for (const id of data.ids || [data.id]) references.invalidate(id, op === 'purge')
    if (
      agent &&
      (op === 'purge' ||
        (op === 'patch' && data.patch?.deleted) ||
        (op === 'organize' && data.action === 'trash'))
    ) {
      // Putting a paper back into the library cannot revive a prior share.
      Promise.resolve(agent('revokeSelection', { paper: data.ids || data.id })).catch(() => {})
    }
    return mirror.changed(op, data, result)
  }
  return { invoke, close, changed, confirmTrash: (ids, zh) => sync?.confirmTrash(ids, zh) ?? true }
}

module.exports = { create, createAgent }
