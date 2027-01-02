'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path')
const { discover, selected, launcher } = require('../../desktop/connect/dsh.cjs')
for (const win of [false, true])
  test('DSH independent, desktop, missing and pinned source · ' + (win ? 'cmd' : 'macOS'), (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-dsh-'))
    t.after(() => fs.rmSync(root, { recursive: true, force: true }))
    const app = path.join(root, 'DeepSeek Harness' + (win ? '' : '.app'))
    const base = path.join(app, win ? 'resources' : 'Contents/Resources')
    const desktop = path.join(base, 'runtime/cli/bin', win ? 'dsh.cmd' : 'dsh')
    const standalone = path.join(root, 'bin', win ? 'dsh.exe' : 'dsh')
    const probe = () =>
      discover([path.dirname(standalone), path.dirname(desktop), path.dirname(standalone)], {
        apps: [app],
        win,
      })
    fs.mkdirSync(path.dirname(desktop), { recursive: true })
    fs.writeFileSync(path.join(base, 'app.asar'), 'fixture')
    assert.deepEqual(probe(), { items: [], gui: true })
    fs.mkdirSync(path.dirname(standalone))
    for (const file of [desktop, standalone]) fs.writeFileSync(file, 'fixture', { mode: 0o700 })
    const inventory = probe()
    assert.deepEqual(
      inventory.items.map((i) => i.source),
      ['cli', 'desktop'],
    )
    const id = selected(inventory).id
    assert.equal(selected(probe(), inventory.items[1].id).source, 'desktop')
    fs.unlinkSync(standalone)
    assert.equal(selected(probe(), id), undefined)
    assert.equal(selected(probe(), 'legacy'), undefined)
    if (!win && process.platform !== 'win32') {
      fs.symlinkSync(desktop, standalone)
      assert.equal(probe().items.length, 1)
      assert.equal(selected(probe()).source, 'desktop')
    }
  })
test('fixed DSH invocation, including a quoted Windows Desktop wrapper', () => {
  assert.deepEqual(launcher('/bin/dsh', false).args, ['--profile', 'acp'])
  const file = 'C:\\Program Files\\DeepSeek Harness\\resources\\runtime\\cli\\bin\\dsh.cmd'
  const start = launcher(file, true, 'C:\\Windows')
  assert.equal(start.bin, 'C:\\Windows\\System32\\cmd.exe')
  assert.equal(start.args.at(-1), '""' + file + '" --profile acp"')
  for (const folder of ['a&b', '%PATH%', 'a"b', 'a\nb'])
    assert.throws(() => launcher(file.replace('Program Files', folder), true, 'C:\\Windows'))
})

for (const win of [true, false])
  test('Antigravity opens Desktop and only discovers public agy · ' + (win ? 'Windows' : 'Mac'), (t) => {
    const { discover } = require('../../desktop/connect/antigravity.cjs')
    const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'pv-agy-')))
    t.after(() => fs.rmSync(root, { recursive: true, force: true }))
    const app = path.join(root, win ? 'Antigravity' : 'Antigravity.app')
    const main = path.join(app, win ? 'Antigravity.exe' : 'Contents/MacOS/Antigravity')
    const base = path.join(app, win ? 'resources/bin' : 'Contents/Resources/bin')
    const cli = path.join(base, win ? 'agy.exe' : 'agy')
    const probe = () => discover([base], { win, apps: [app] })
    fs.mkdirSync(path.dirname(main), { recursive: true })
    fs.mkdirSync(base, { recursive: true })
    for (const file of [main, path.join(base, 'agy-desktop-helper'), path.join(base, 'language_server')])
      fs.writeFileSync(file, 'stub', { mode: 0o700 })
    assert.deepEqual(probe(), { items: [], desktop: win ? main : app })
    fs.writeFileSync(cli, 'stub', { mode: 0o700 })
    const found = probe()
    assert.equal(found.items.length, 1)
    assert.equal(found.items[0].source, 'desktop')
    fs.unlinkSync(cli)
    assert.equal(selected(probe(), found.items[0].id), undefined)
  })
test(
  'Native Windows invokes the standard dsh.cmd wrapper with fixed arguments',
  { skip: process.platform !== 'win32' },
  (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pv wrapper '))
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
    const file = path.join(dir, 'dsh.cmd')
    fs.writeFileSync(file, '@echo %1/%2\r\n')
    const { bin, args, windowsVerbatimArguments } = launcher(file)
    assert.equal(
      require('node:child_process')
        .execFileSync(bin, args, { windowsVerbatimArguments, encoding: 'utf8' })
        .trim(),
      '--profile/acp',
    )
  },
)
test('Removed provider does not redirect grants, erase preferences or break unrelated providers', async (t) => {
  const { create } = require('../../desktop/connect/index.cjs')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-obsolete-'))
  const file = path.join(dir, 'connections/providers.json')
  fs.mkdirSync(path.dirname(file))
  const cfg = {
    provider: 'doubao',
    doubaoSource: 'a'.repeat(64),
    translation: 'local',
    choices: { doubao: { enabled: true }, claude: { model: 'old', enabled: true } },
    local: { base: 'http://localhost:9090', model: 'my-model' },
    purposeLimits: { doubao: 'ask' },
  }
  fs.writeFileSync(file, JSON.stringify(cfg))
  const open = () => create({ dir, electron: {}, send() {} })
  let app = open()
  t.after(() => {
    app.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  for (let i = 0; i < 2; i++) {
    const state = await app.invoke('connect.status')
    assert.equal(state.issue, '')
    assert.equal(state.provider, '')
    assert(!state.ready)
    assert.equal(state.translation, 'local')
    assert.equal(state.local.model, 'my-model')
    assert(!state.routes.agy.ready)
    await app.invoke('connect.save', { translation: 'local' })
    const saved = JSON.parse(fs.readFileSync(file))
    assert(!saved.choices.doubao && saved.choices.claude.enabled)
    assert(!saved.doubaoSource && !saved.purposeLimits?.doubao)
    assert(!state.installed.doubao && !state.routes.doubao)
    await assert.rejects(app.invoke('connect.models', { provider: 'doubao' }))
    await assert.rejects(app.invoke('connect.installComponent', { provider: 'doubao', allow: true }))
    await assert.rejects(app.invoke('connect.doubaoSignIn', { allow: true }))
    app.close()
    app = open()
  }
})

for (const kind of ['agy', 'dsh', 'workbuddy', 'opencode'])
  test(kind + ' source persists across restart and switching cannot inherit permission', async (t) => {
    const sources =
      kind === 'dsh'
        ? require('../../desktop/connect/dsh.cjs')
        : kind === 'agy'
          ? require('../../desktop/connect/antigravity.cjs')
          : require('../../desktop/connect/companion.cjs')
    const a = { file: 'one', source: 'cli', id: 'a'.repeat(64) }
    const b = { file: 'two', source: 'desktop', id: 'b'.repeat(64) }
    let items = [a, b]
    t.mock.method(sources, 'discover', () => ({ items, gui: true, desktop: 'known app' }))
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-source-'))
    const opened = []
    const open = () =>
      require('../../desktop/connect/index.cjs').create({
        dir,
        electron: {
          shell: {
            openPath: async (file) => {
              opened.push(file)
              return ''
            },
          },
        },
        send() {},
      })
    let client = open()
    t.after(() => {
      client.close()
      fs.rmSync(dir, { recursive: true, force: true })
    })
    const call = (op, data) => client.invoke('connect.' + op, data)
    const save = () => call('save', { provider: kind, choices: { [kind]: { model: 'm', enabled: true } } })
    assert.equal((await save()).installed[kind + 'Source'], a.id)
    const next = await call('agentSource', { kind, id: b.id })
    assert.equal(next.installed[kind + 'Source'], b.id)
    assert.equal(next.ready, false)
    assert.equal((await save()).ready, true)
    client.close()
    client = open()
    assert.equal((await call('status')).installed[kind + 'Source'], b.id)
    items = [a]
    const status = await call('status')
    assert.equal(status.ready, false)
    assert.equal(status.installed[kind + 'Source'], b.id)
    await assert.rejects(call('agentSource', { kind, id: 'z' }))
    await assert.rejects(call('save', { [kind + 'Source']: a.id }))
    if (kind === 'agy') {
      await call('openAntigravity', { path: 'not allowed', text: 'do not send' })
      assert.deepEqual(opened, ['known app'])
    }
  })
for (const win of [false, true])
  for (const [brand, layout] of [
    ['DSH NEXT', 'app'],
    ['DSH Desktop', 'app.asar.unpacked'],
    ['DSH NEXT', 'app.asar'],
  ])
    test(brand + ' discovers packaged CLI without changing PATH ' + layout + ' ' + win, (t) => {
      const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'pv-dsh-next-')))
      t.after(() => fs.rmSync(root, { recursive: true, force: true }))
      const app = path.join(root, brand + (win ? '' : '.app'))
      const cli = path.join(app, win ? 'resources' : 'Contents/Resources', layout, 'lib/desktop-cli.js')
      const binary = path.join(app, win ? brand + '.exe' : 'Contents/MacOS/' + brand)
      for (const file of [cli, binary]) {
        fs.mkdirSync(path.dirname(file), { recursive: true })
        fs.writeFileSync(file, 'test', { mode: 0o700 })
      }
      const { items } = discover([], { win, apps: [app, app] })
      assert.equal(items.length, 1)
      assert.equal(items[0].label, brand)
      assert.deepEqual(launcher(items[0].file, win), {
        bin: binary,
        args: [cli, '--profile', 'acp'],
        electron: true,
      })
      fs.unlinkSync(binary)
      assert(!discover([], { win, apps: [app] }).items.length)
    })
test('Google component installation verifies both the transport and final executable, rejects replacement', async (t) => {
  const { install, verify } = require('../../desktop/connect/google-runtime.cjs')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-agy-test-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const sha = require('node:crypto').hash('sha256', 'fixture')
  const build = { file: 'agy.exe', sha, binary: sha, url: 'https://local.invalid/component' }
  const load = (body) =>
    install(
      root,
      AbortSignal.timeout(10000),
      async (_, options) => {
        assert.equal(options.redirect, 'error')
        assert.equal(options.credentials, 'omit')
        return new Response(body)
      },
      build,
    )
  await assert.rejects(load('tampered'), /verification/)
  const target = await load('fixture')
  assert(verify(target, build))
  fs.writeFileSync(target, 'other')
  assert(!verify(target, build))
  await assert.rejects(load('fixture'), /verification/)
  assert.equal(fs.readFileSync(target, 'utf8'), 'other')
  assert.deepEqual(fs.readdirSync(path.dirname(target)), ['agy.exe'])
})

test(
  'public agy symlinks support the Mac CLI archive but exclude the IDE launcher',
  { skip: process.platform === 'win32' },
  (t) => {
    const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'pv-agy-alias-')))
    t.after(() => fs.rmSync(root, { recursive: true, force: true }))
    const { discover } = require('../../desktop/connect/antigravity.cjs')
    const alias = path.join(root, 'agy')
    const run = () => discover([root], { win: false, apps: [] }).items.filter((i) => i.source === 'cli')
    for (const [file, size] of [
      ['antigravity', 1],
      ['Antigravity.app/Contents/MacOS/Antigravity', 0],
    ]) {
      const f = path.join(root, file)
      fs.mkdirSync(path.dirname(f), { recursive: true })
      fs.writeFileSync(f, 'stub', { mode: 0o700 })
      fs.symlinkSync(f, alias)
      assert.equal(run().length, size)
      fs.unlinkSync(alias)
    }
  },
)
