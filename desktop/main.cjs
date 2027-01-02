const electron = require('electron'),
  { app, ipcMain, BrowserWindow, dialog, protocol, net, session, Menu } = electron
const path = require('node:path'),
  fs = require('node:fs'),
  { pathToFileURL } = require('node:url')
const { Store, atomic, hash } = require('./store.cjs')
const { guide, practiceId } = require('./guide.cjs')
const base = path.join(__dirname, '..'),
  dist = path.join(base, 'dist')
if (process.env.PV_HOME) {
  fs.mkdirSync(process.env.PV_HOME, { recursive: true })
  app.setPath('userData', path.resolve(process.env.PV_HOME))
}
const defaults = require('./setup-defaults.cjs')
const setupNonce = defaults.flag(process.argv.slice(1))
const home = app.getPath('userData'),
  config = path.join(home, 'location.json'),
  defaultRoot = path.join(home, 'Library')
let win,
  store,
  passages,
  mirrorPreview,
  news,
  copies,
  connection,
  relocation,
  quitting,
  pending = [],
  ready = false
const send = (e) => {
  if (win && !win.isDestroyed() && ready) win.webContents.send('update', e)
  else pending.push(e)
}
function open(paper, page, text) {
  if (!/^[0-9a-f]{64}$/.test(paper)) return
  send({ type: 'open', paper, page: +page || 1, text: String(text || '').slice(0, 1000) })
  win?.show()
}
function url(s) {
  try {
    let u = new URL(s)
    if (u.searchParams.has('note')) {
      const target = require('./note-link.cjs').parse(u)
      if (target) {
        send(target)
        win?.show()
      }
      return
    }
    if (u.protocol === 'paperviz:' && u.hostname === 'open')
      open(u.pathname.slice(1), u.searchParams.get('page'), u.searchParams.get('text'))
  } catch {}
}
function accept(p) {
  if (/^paperviz:/.test(p)) url(p)
  else if (path.isAbsolute(p) && /\.pdf$/i.test(p) && fs.statSync(p, { throwIfNoEntry: false })?.isFile())
    send({ type: 'import', name: path.basename(p), bytes: fs.readFileSync(p) })
}
app.on('open-url', (e, u) => {
  e.preventDefault()
  if (!quitting) url(u)
})
app.on('open-file', (e, p) => {
  e.preventDefault()
  if (!quitting) accept(p)
})
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'pv',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true },
  },
])
const trusted = 'pv://reader/index.html'
const printer = require('./printer.cjs').createPrinter(electron)
async function choose(extensions, properties = ['openFile'], title) {
  const r = await dialog.showOpenDialog(win, {
    properties,
    ...(title && { title, message: title }),
    filters: extensions ? [{ name: extensions.join(', '), extensions }] : [],
  })
  return r.filePaths[0]
}
async function call(op, d) {
  const { id, kind, value, paper } = d
  if (op === 'connect.attachment') {
    const a = await connection.invoke(op, { key: d.key, parent: d.parent, server: d.server })
    const { bytes, ...meta } = a
    const prior = store.item(meta.sha256)?.metadata?.zotero
    if (
      prior &&
      (prior.key !== meta.key ||
        (prior.server && prior.server !== meta.server) ||
        (prior.parent || prior.key) !== (meta.parent || meta.key))
    )
      throw Error('相同 PDF 已关联其他条目，请先核对 · This PDF is linked to a different Zotero item.')
    return store.importPDF(bytes, meta.title + '.pdf', {
      title: meta.title,
      author: meta.author,
      manual: true,
      zotero: meta,
    })
  }
  if (op.startsWith('connect.')) return connection.invoke(op, d)
  switch (op) {
    case 'inbox':
      return news.invoke(d)
    case 'lens.word':
      return require('./lens.cjs').lexical(d.text)
    case 'lens.stars':
    case 'lens.terms':
      passages ??= require('./passages.cjs').service(store.root)
      return passages.search(
        op === 'lens.stars' ? { mode: 'savedPage', q: d.q, offset: d.offset } : { mode: 'terms' },
      )
    case 'lens.say':
      return require('./lens.cjs').speak(d.text)
    case 'lens.stop':
      return require('./lens.cjs').stopVoice()
    case 'lens.system':
      if (process.platform === 'darwin' && win?.webContents.showDefinitionForSelection) {
        win.webContents.showDefinitionForSelection()
        return true
      }
      return false
    case 'init': {
      // A PDF or a paper/note link has priority over start-up dialogs.
      const deskLaunch = !ready && !pending.some((e) => ['open', 'open-note', 'import'].includes(e.type))
      ready = true
      setImmediate(() => pending.splice(0).forEach(send))
      return {
        ...store.list(),
        deskLaunch,
        startup: deskLaunch ? news.startup() : [],
        defaultsApplied: fs.existsSync(path.join(home, 'default-setup.json')),
        sampleHash: practiceId,
        pendingRemovals: store.pendingRemovals,
        keyRepair: store.keyRepair,
        root: store.root,
        atDefaultLibrary: store.root === defaultRoot,
        version: app.getVersion(),
        platform: process.platform,
        locale: app.getLocale(),
      }
    }
    case 'search.prepare':
      // Start the worker on intent. Defer indexing and reading note
      // bodies until an actual query, even if focus came from Tab.
      passages ??= require('./passages.cjs').service(store.root)
      return
    case 'list': {
      if (!d.q) return store.list()
      passages ??= require('./passages.cjs').service(store.root)
      const matches = await passages.search({ mode: 'papers', q: d.q }).catch(() => undefined)
      return store.list(d.q, matches)
    }
    case 'note.find':
      passages ??= require('./passages.cjs').service(store.root)
      return passages.search({
        mode: 'deskNotes',
        q: d.q,
        folder: d.folder,
        loose: !!d.loose,
        offset: d.offset,
        entry: d.entry,
      })
    case 'note.link':
      passages ??= require('./passages.cjs').service(store.root)
      return passages.search({ mode: 'noteLink', paper, token: d.token })
    case 'mirror.preview':
      mirrorPreview ??= require('./connect/mirror-preview.cjs').service(store.root)
      return mirrorPreview.run(d)
    case 'mirror.cancel':
      if (typeof d.request === 'string') mirrorPreview?.stop(d.request)
      return
    case 'revisit':
      passages ??= require('./passages.cjs').service(store.root)
      return passages.search({ mode: 'revisit', paper, entry: d.entry })
    case 'history':
      passages ??= require('./passages.cjs').service(store.root)
      return passages.search({
        mode: 'history',
        kind,
        paper,
        q: String(d.q || '').slice(0, 300),
        scope: d.scope,
        includeHome: d.includeHome === true,
      })
    case 'pair.citations':
      return require('./pair-note.cjs').citationLabels(store, d)
    case 'pair.note':
      return require('./pair-note.cjs').savePair(store, d)
    case 'passages':
      passages ??= require('./passages.cjs').service(store.root)
      return passages.search({
        mode: d.reading === true ? 'reading' : 'passages',
        q: String(d.q || '').slice(0, 180),
        offset: d.offset,
      })
    case 'read':
      return store.read(id)
    case 'open':
      return store.item(id)
    case 'guide':
      return guide(store, d)
    case 'import': {
      const meta = { folder: d.folder, practice: d.companion !== false }
      return d.queued ? store.importQueued(d.bytes, d.name, meta) : store.importPDF(d.bytes, d.name, meta)
    }
    case 'relink': {
      const f = await choose(['pdf'])
      if (!f) return false
      let b = fs.readFileSync(f)
      if (hash(b) !== id) throw Error('Different version, import separately / 版本不符，请另行导入')
      atomic(store.file(id), b)
      return true
    }
    case 'patch':
      return store.patch(id, d.patch, d.automatic === true)
    case 'setting':
      if (d.key === 'selection')
        return connection.invoke(value ? 'connect.share' : 'connect.clearSelection', value || {})
      if (['prefs', 'folders', 'pin'].includes(d.key)) return store.set(d.key, value)
      break
    case 'removeFolder':
      return store.removeFolder(id)
    case 'candidates':
      return store.candidates(id)
    case 'organize':
      if (d.action === 'trash' && !(await connection.confirmTrash(d.ids, d.zh !== false)))
        return { cancelled: true }
      return store.organize(d.ids, d.action, d.folder, d.origins)
    case 'purgeReview':
      return require('./purge-links.cjs').review(store.db, d.ids)
    case 'purge':
      return store.purge(d.ids || id, d.choice)
    case 'ocr.index':
      return require('./ocr-index.cjs').change(store, d)
    case 'indexBatch':
      return store.indexBatch(id, d.items, !!d.missingOnly)
    case 'index':
      return store.index(id, d.num, value)
    case 'pages':
      return store.pages(id)
    case 'records':
      return store.records(id, d.reader === true)
    case 'entryStart':
      return require('./entries.cjs').opening(store.db, paper, kind, d.preferred, () => {
        passages ??= require('./passages.cjs').service(store.root)
        return passages.search({ mode: 'opening', paper, kind, preferred: d.preferred })
      })
    case 'entries':
      return require('./entries.cjs').entries(store.db, paper, kind, id)
    case 'drafts':
      return require('./connect/agent-drafts.cjs').listDrafts(store.db, paper)
    case 'revisions':
      return require('./entries.cjs').revisions(store.db, paper, id)
    case 'tr.delta':
      return require('./translation.cjs').change(store, d)
    case 'composer':
      return require('./composer.cjs').change(store, d)
    case 'save':
      if (
        kind === 'history' &&
        [require('./composer.cjs').prefix, require('./connect/agent-drafts.cjs').prefix].some((prefix) =>
          String(id).startsWith(prefix),
        )
      )
        throw Error('Reserved history id')
      if (d.edit) return require('./entries.cjs').commit(store, d)
      if (kind === 'chat' && require('./composer.cjs').read(store.db, paper, id))
        throw Error('Session has pending edits / 会话已变更，请重新打开')
      return store.save(
        paper,
        kind,
        id,
        kind === 'tr' && typeof value === 'string' ? JSON.parse(value) : value,
      )
    case 'dismiss':
      return require('./connect/agent-drafts.cjs').dismissDraft(store.db, paper, id)
    case 'print.prepare':
      return printer.prepare(kind)
    case 'print.discard':
      return printer.discard(kind)
    case 'print':
      return printer.print(d.html)
    case 'lens.export':
    case 'export':
    case 'backup': {
      const r = await dialog.showSaveDialog(win, {
        defaultPath:
          op === 'backup'
            ? 'PaperViz-' + new Date().toISOString().slice(0, 10) + '.json'
            : path.basename(d.name.replace(/[\\/:?*"<>|]/g, '-')),
      })
      if (r.canceled) return false
      if (!/\.(?:md|json|pdf|png|txt)$/i.test(r.filePath)) throw Error('Unsupported extension / 无效扩展名')
      const file = require('./export-path.cjs').exportPath(store.root, r.filePath)
      if (op === 'lens.export') {
        if (!/\.md$/i.test(r.filePath)) throw Error('Choose a Markdown file / 请选择 Markdown 文件')
        passages ??= require('./passages.cjs').service(store.root)
        return passages.search({
          mode: 'exportSaved',
          q: d.q,
          lang: d.lang,
          version: d.version,
          file,
        })
      }
      atomic(file, op === 'backup' ? store.jsonBackup() : (d.bytes ?? d.text))
      return true
    }
    case 'library.copyStatus':
      return copies?.status() || { state: 'idle' }
    case 'library.cancelCopy':
      copies?.cancel()
      return
    case 'library.copy': {
      if (relocation) throw Error('正在切换书库 · Switching libraries')
      copies ??= require('./copy-task.cjs').manager(store, send)
      const parent = await choose(
        null,
        ['openDirectory', 'createDirectory'],
        (store.get('prefs')?.lang || process.env.PV_LANG || app.getLocale()).startsWith('zh')
          ? '选择副本的存放位置'
          : 'Choose where to save the library copy',
      )
      if (parent && !relocation) return copies.start(parent)
      return
    }
    case 'restore': {
      const f = await choose(['json'])
      if (!f) return null
      return store.restoreReport(require('./backup-json.cjs').readBackup(f))
    }
    case 'library.open':
    case 'library.default':
    case 'library.recover':
    case 'location': {
      if (relocation) return
      const { planLibrary, planRecovery, recoveryTarget } = require('./library-location.cjs')
      const zh = (store.get('prefs')?.lang || process.env.PV_LANG || app.getLocale()).startsWith('zh')
      let target, options
      if (op === 'library.recover') {
        const file = await choose(['json'], ['openFile'], zh ? '选择备份文件' : 'Choose a backup')
        if (!file) return
        const restore = require('./backup-json.cjs').readBackup(file)
        if (!['paperviz/1', 'paperviz-web/1'].includes(restore?.format))
          throw Error('Invalid backup / 备份格式无效')
        const parent = await choose(
          null,
          ['openDirectory', 'createDirectory'],
          zh ? '选择新书库的存放位置' : 'Choose where to create the restored library',
        )
        if (!parent) return
        target = recoveryTarget(parent)
        options = { restore }
      } else if (op === 'location') {
        const f = await choose(null, ['openDirectory', 'createDirectory'])
        if (!f) return
        target = path.join(f, 'PaperViz Library')
      } else {
        target =
          op === 'library.default'
            ? defaultRoot
            : await choose(
                null,
                ['openDirectory'],
                zh ? '选择含有 library.sqlite 的书库目录' : 'Choose the folder containing library.sqlite',
              )
        options = { open: true }
      }
      if (!target || target === store.root || relocation) return
      const commit =
        op === 'library.recover'
          ? planRecovery(store, target, options.restore)
          : planLibrary(store, target, options)
      relocation = () => {
        const result = commit()
        const remember = () => atomic(config, JSON.stringify(target))
        if (result?.then) return result.then(remember)
        remember()
      }
      app.quit()
      return
    }
    case 'reveal':
      return electron.shell.openPath(store.root)
    case 'fullscreen':
      win.setFullScreen(!win.isFullScreen())
      return
  }
  throw Error('Unknown action / 无效操作')
}
if (!app.requestSingleInstanceLock()) {
  if (setupNonce !== null) app.exit(3)
  else app.quit()
} else if (setupNonce !== null) {
  app.dock?.hide()
  app
    .whenReady()
    .then(async () => {
      const result = await defaults.initialize({
        home,
        locale: process.env.PV_LANG || app.getLocale(),
        version: app.getVersion(),
        electron,
        nonce: setupNonce,
      })
      process.stdout?.write(JSON.stringify(result) + '\n')
      app.exit(0)
    })
    .catch(() => {
      process.stderr?.write('PaperViz setup failed. Check library availability, version and disk access.\n')
      app.exit(2)
    })
} else {
  app.on('second-instance', (_, argv) => {
    if (quitting || defaults.flag(argv.slice(1)) !== null) return
    win?.show()
    argv.slice(1).forEach(accept)
  })
  app.on('window-all-closed', () => app.quit())
  app.on('will-quit', (event) => {
    if (quitting === 'closed') return
    if (quitting) return event.preventDefault()
    const cleaning = copies?.idle()
    if (cleaning) {
      event.preventDefault()
      quitting = 'copy'
      copies.cancel()
      cleaning.then(() => {
        quitting = undefined
        app.quit()
      })
      return
    }
    quitting = 'closing'
    news?.close()
    mirrorPreview?.stop()
    passages?.close()
    connection?.close()
    // app.quit can be cancelled by the reader. Neither a library copy nor
    // a queued relaunch should remain behind when the user chooses Stay.
    const report = (e) => dialog.showErrorBox('PaperViz', e.message)
    const finish = () => {
      try {
        if (relocation) app.relaunch()
      } catch (e) {
        report(e)
      }
      try {
        store?.close()
      } catch (e) {
        report(e)
      } finally {
        quitting = 'closed'
      }
    }
    try {
      const recovery = relocation?.()
      if (recovery) {
        event.preventDefault()
        // All windows have accepted close. Keep this process alive until
        // publication or complete cleanup, even on another quit request.
        recovery.catch(report).finally(() => {
          finish()
          app.quit()
        })
        return
      }
    } catch (e) {
      report(e)
    }
    finish()
  })
  app
    .whenReady()
    .then(async () => {
      protocol.handle('pv', (r) => {
        const u = new URL(r.url),
          file = path.resolve(dist, '.' + decodeURIComponent(u.pathname))
        if (u.host !== 'reader' || !file.startsWith(dist + path.sep))
          return new Response(null, { status: 403 })
        return net.fetch(pathToFileURL(file).href)
      })
      session.defaultSession.setPermissionRequestHandler((wc, p, cb) => cb(false))
      const located = fs.existsSync(config)
      const root = located ? JSON.parse(fs.readFileSync(config)) : defaultRoot
      if (!path.isAbsolute(root) && located) throw Error('Invalid library location / 书库路径无效')
      const database = path.join(root, 'library.sqlite')
      if (
        ((!located && !fs.existsSync(database)) ||
          (fs.existsSync(database) && !fs.statSync(database).size)) &&
        fs.existsSync(path.join(root, 'originals')) &&
        fs.readdirSync(path.join(root, 'originals')).some((name) => name.toLowerCase().endsWith('.pdf'))
      )
        throw Error('Library database missing. Keep your originals. / 缺少书库数据库，请保留原件。')
      if (located && !fs.existsSync(path.join(root, 'library.sqlite'))) {
        const target = await choose(null, ['openDirectory'])
        if (!target) throw Error('Library offline / 请重新连接书库')
        store = require('./library-location.cjs').reconnect(target, (folder) =>
          atomic(config, JSON.stringify(folder)),
        )
      } else store = new Store(root)
      const { create, createAgent } = require('./connect/index.cjs')
      connection = create({
        electron,
        dir: home,
        send,
        store,
        agent: createAgent({ db: store.db, open, send }),
      })
      news = require('./news.cjs').createNews({
        home,
        current: app.getVersion(),
        send,
        isolated: Boolean(process.env.PV_HOME),
        open: (url) => electron.shell.openExternal(url),
      })
      ipcMain.handle('call', (event, op, d) => {
        if (
          event.sender !== win.webContents ||
          event.senderFrame !== win.webContents.mainFrame ||
          event.senderFrame.url !== trusted
        )
          throw Error('Origin denied')
        return call(op, d).then((result) => {
          if (op === 'organize' && result?.cancelled) return result
          if (op === 'pair.note' && result.created)
            connection.changed('save', { paper: result.owner, kind: 'note', id: result.id }, result)
          else connection.changed(op, d, result)
          if (op === 'purge')
            for (const paper of result.destinations)
              connection.changed('save', { paper, kind: 'note' }, result)
          return result
        })
      })
      if (app.isPackaged && !process.env.PV_HOME) app.setAsDefaultProtocolClient('paperviz')
      win = new BrowserWindow({
        width: 1430,
        height: 940,
        minWidth: 710,
        minHeight: 530,
        backgroundColor: '#f5f0e6',
        show: false,
        autoHideMenuBar: true,
        webPreferences: {
          preload: path.join(__dirname, 'preload.cjs'),
          sandbox: true,
          nodeIntegration: false,
          contextIsolation: true,
          webSecurity: true,
          spellcheck: false,
        },
      })
      win.webContents.on('will-prevent-unload', (event) => {
        const zh = (store.get('prefs')?.lang || process.env.PV_LANG || app.getLocale()).startsWith('zh')
        const choice = dialog.showMessageBoxSync(win, {
          type: 'warning',
          title: 'PaperViz',
          message: zh ? '还有仅在内存中的修改' : 'Some changes are only in memory',
          detail: zh
            ? '离开后这些修改将丢失。可先返回，在「设置 → 通用」导出未保存的内容。'
            : 'Leaving will discard these changes. Stay and export unsaved content in Settings → General.',
          buttons: zh ? ['返回应用', '放弃并离开'] : ['Stay', 'Discard and leave'],
          defaultId: 0,
          cancelId: 0,
        })
        if (choice === 1) event.preventDefault()
        else relocation = undefined
      })
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      win.webContents.on('will-navigate', (e) => e.preventDefault())
      Menu.setApplicationMenu(
        Menu.buildFromTemplate([
          ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
          { role: 'editMenu' },
          {
            label: 'View',
            submenu: [
              { role: 'resetZoom' },
              { role: 'zoomIn' },
              { role: 'zoomOut' },
              { role: 'togglefullscreen' },
            ],
          },
          { role: 'windowMenu' },
        ]),
      )
      win.once('closed', () => printer.shutdown())
      win.once('ready-to-show', () => win.show())
      process.argv.slice(1).forEach(accept)
      await win.loadURL(trusted)
    })
    .catch((e) => {
      dialog.showErrorBox(
        'PaperViz',
        e.message +
          '\n\n' +
          (app.getLocale().startsWith('zh')
            ? '启动已停止。请保留整个书库和升级前的副本，检查磁盘空间与目录权限。请在独立目录恢复备份。'
            : 'Startup stopped. Keep the whole library and pre-upgrade copy. Check disk space and access. Restore a backup in a separate folder.'),
      )
      app.quit()
    })
}

app.on('before-quit', () => require('./lens.cjs').stopVoice())
