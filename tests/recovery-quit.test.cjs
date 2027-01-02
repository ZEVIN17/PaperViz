'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { runInNewContext } = require('node:vm')
const main = require('node:fs').readFileSync(require.resolve('../desktop/main.cjs'), 'utf8')
const nextTurn = () => new Promise(setImmediate)

// Run the real handlers with stand-ins for all native effects. No Electron
// process, user profile or filesystem permissions are needed for these tests.
async function fixture({ sync, failWrite, failLaunch, broken } = {}) {
  const log = []
  const gate = Promise.withResolvers()
  const app = Object.assign(new EventEmitter(), {
    getPath: () => '.',
    getLocale: () => 'en',
    getVersion: () => require('../package.json').version,
    requestSingleInstanceLock: () => true,
    whenReady: () => Promise.resolve(),
    quit: () => log.push('quit'),
    relaunch() {
      log.push('launch')
      if (failLaunch) throw Error('failed relaunch')
    },
  })
  let invoke
  const contents = Object.assign(new EventEmitter(), {
    mainFrame: { url: 'pv://reader/index.html' },
    setWindowOpenHandler() {},
  })
  const modules = {
    electron: {
      app,
      dialog: {
        showOpenDialog: async () => ({ filePaths: ['mock'] }),
        showMessageBoxSync: () => 0,
        showErrorBox: (_, detail) => log.push(detail),
      },
      ipcMain: {
        handle: (_, handler) => {
          invoke = handler
        },
      },
      BrowserWindow: class extends EventEmitter {
        webContents = contents
        show() {
          throw Error('window has closed')
        }
        loadURL() {}
      },
      protocol: { registerSchemesAsPrivileged() {}, handle() {} },
      session: { defaultSession: { setPermissionRequestHandler() {} } },
      Menu: { setApplicationMenu() {}, buildFromTemplate() {} },
    },
    'node:path': require('node:path'),
    'node:url': require('node:url'),
    'node:fs': {
      existsSync: (file) =>
        !!broken && (file.endsWith('originals') || (broken === 'empty' && file.endsWith('library.sqlite'))),
      statSync: () => ({ size: 0 }),
      readdirSync: () => ['retained.pdf'],
    },
    './store.cjs': {
      Store: class {
        root = 'original'
        get() {
          return { lang: 'en' }
        }
        close() {
          log.push('close')
        }
      },
      atomic(_, data) {
        if (failWrite) throw Error('failed config')
        log.push('remember-' + JSON.parse(data))
      },
    },
    './guide.cjs': {},
    './setup-defaults.cjs': { flag: require('../desktop/setup-defaults.cjs').flag },
    './news.cjs': { createNews: () => ({ close() {} }) },
    './printer.cjs': { createPrinter: () => ({}) },
    './connect/index.cjs': {
      createAgent() {},
      create: () => ({ close: () => log.push('disconnect'), changed() {} }),
    },
    './backup-json.cjs': { readBackup: () => ({ format: 'paperviz/1' }) },
    './library-location.cjs': {
      recoveryTarget: () => 'new',
      planRecovery: () => () => {
        log.push('commit')
        return sync ? 'restored' : gate.promise
      },
    },
  }
  runInNewContext(main, {
    require(name) {
      assert(Object.hasOwn(modules, name), name)
      return modules[name]
    },
    __dirname: '.',
    process: { env: {}, argv: [] },
  })
  await nextTurn()
  if (broken) return { log, invoke }
  assert.deepEqual(log, [])
  await invoke({ sender: contents, senderFrame: contents.mainFrame }, 'library.recover', {})
  assert.deepEqual(log, ['quit'])
  function willQuit() {
    let prevented = false
    app.emit('will-quit', {
      preventDefault() {
        prevented = true
      },
    })
    return prevented
  }
  return { app, gate, log, contents, willQuit }
}

test('repeated quits cannot duplicate a pending recovery, prematurely change library, or reopen a window', async () => {
  const { app, gate, log, willQuit } = await fixture()
  assert(willQuit())
  assert(willQuit())
  app.emit('second-instance', {}, ['app'])
  assert.deepEqual(log, ['quit', 'disconnect', 'commit'])
  gate.resolve('restored')
  await nextTurn()
  assert(!willQuit())
  assert.deepEqual(log, ['quit', 'disconnect', 'commit', 'remember-new', 'launch', 'close', 'quit'])
})

test('flush and pointer-write failures keep the initial pointer and close once', async () => {
  for (const failWrite of [false, true]) {
    const { gate, log, willQuit } = await fixture({ failWrite })
    assert(willQuit())
    if (failWrite) gate.resolve('restored')
    else gate.reject(Error('failed flush'))
    await nextTurn()
    assert(!willQuit())
    assert.deepEqual(log, [
      'quit',
      'disconnect',
      'commit',
      failWrite ? 'failed config' : 'failed flush',
      'launch',
      'close',
      'quit',
    ])
  }
})

test('Stay cancels the planned restore, including any relaunch on the next normal exit', async () => {
  const { contents, log, willQuit } = await fixture()
  contents.emit('will-prevent-unload', {
    preventDefault() {
      assert.fail('discarded edits')
    },
  })
  assert(!willQuit())
  assert.deepEqual(log, ['quit', 'disconnect', 'close'])
})

test('small recoveries complete synchronously, even when the relaunch itself fails', async () => {
  const { log, willQuit } = await fixture({ sync: true, failLaunch: true })
  assert(!willQuit())
  assert.deepEqual(log, [
    'quit',
    'disconnect',
    'commit',
    'remember-new',
    'launch',
    'failed relaunch',
    'close',
  ])
})

for (const broken of ['missing', 'empty'])
  test('Protect existing originals when database is ' + broken, async () => {
    const { log, invoke } = await fixture({ broken })
    assert.equal(invoke, undefined)
    assert.match(log[0], /Library database missing/)
    assert.match(log[0], /separate folder/)
    assert.equal(log[1], 'quit')
  })
