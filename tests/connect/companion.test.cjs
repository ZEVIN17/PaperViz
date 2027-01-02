'use strict'
const test = require('node:test')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { hash } = require('node:crypto')
const assert = require('node:assert/strict')
const {
  discover,
  launcher,
  location,
  install,
  tree,
  builds,
} = require('../../desktop/connect/companion.cjs')
const { selected } = require('../../desktop/connect/dsh.cjs')
function temp(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pv tools-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }))
  return root
}
function write(root, name, content = 'fixture') {
  const file = path.join(root, name)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content, { mode: 0o700 })
  return fs.realpathSync.native(file)
}
for (const win of [false, true])
  test('official runtime locations, no shell fallback or desktop token reuse, Windows=' + win, (t) => {
    const dir = temp(t)
    const data = win ? dir : path.join(dir, 'Library/Application Support')
    const options = { win, home: dir, data, apps: [dir] }
    const list = (kind) => discover(kind, [dir, dir], options)
    write(dir, (win ? 'WorkBuddy/' : 'WorkBuddy.app/Contents/MacOS/') + 'WorkBuddy' + (win ? '.exe' : ''))
    assert(list('workbuddy').gui)
    write(dir, 'codebuddy.cmd', 'fake')
    assert(!list('workbuddy').items.length)
    const js = write(dir, 'node_modules/@tencent-ai/codebuddy-code/bin/codebuddy', '#!/usr/bin/env node\n')
    const chosen = list('workbuddy')
    assert.equal(chosen.items.length, 1)
    assert.deepEqual(launcher('workbuddy', js, ['--acp']), {
      bin: process.execPath,
      args: [js, '--acp'],
      electron: true,
    })
    const another = write(dir, 'codebuddy' + (win ? '.exe' : ''))
    assert.equal(list('workbuddy').items.length, 2)
    assert.equal(selected(list('workbuddy'), chosen.items[0].id).file, js)
    fs.unlinkSync(js)
    assert.equal(selected(list('workbuddy'), chosen.items[0].id), undefined)
    assert.equal(list('workbuddy').items[0].file, another)
    write(dir, '.opencode/bin/opencode' + (win ? '.exe' : ''))
    assert.equal(list('opencode').items.length, 1)
  })
test('private installation rejects redirects and a changed archive before extraction', async (t) => {
  const root = temp(t)
  location(root)
  const spec = builds['darwin-arm64'].workbuddy
  const get = async (url, opts) => {
    assert.equal(url, spec.url)
    assert.equal(opts.credentials, 'omit')
    assert.equal(opts.redirect, 'error')
    return new Response(Buffer.from('fake'))
  }
  await assert.rejects(
    install('workbuddy', AbortSignal.timeout(5000), get, spec),
    (e) => e.cause.message === 'Invalid archive',
  )
  await assert.rejects(
    install(
      'workbuddy',
      AbortSignal.timeout(5000),
      async () => Response.redirect('https://example.invalid/'),
      spec,
    ),
  )
  await assert.rejects(install('codex', AbortSignal.timeout(5000), get, spec))
  assert.deepEqual(fs.readdirSync(path.join(root, 'components')), [])
})
test('verify auxiliary libraries, preserve a changed component and reject links', async (t) => {
  const root = temp(t)
  location(root)
  const spec = builds['darwin-arm64'].workbuddy
  const dir = path.join(root, 'components', 'workbuddy-' + spec.version)
  write(dir, spec.entry)
  const helper = write(dir, 'resources/agent', 'one')
  const signal = AbortSignal.timeout(5000)
  const digest = await tree(dir, signal)
  fs.writeFileSync(helper, 'two')
  assert.notEqual(await tree(dir, signal), digest)
  await assert.rejects(
    install('workbuddy', signal, async () => assert.fail('network'), spec),
    /component changed/,
  )
  assert.equal(fs.readFileSync(helper, 'utf8'), 'two')
  fs.linkSync(helper, path.join(dir, 'linked'))
  await assert.rejects(tree(dir, signal), /Invalid entry/)
})
