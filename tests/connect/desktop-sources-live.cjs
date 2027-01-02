'use strict'
// Optional macOS install test. Provide a verified copy of DSH NEXT.app in
// PV_DSH_NEXT, and optionally the pinned Google CLI archive in PV_AGY_TAR.
// Discovery + model catalogs only. No inference or authentication request.
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const { launch, root } = require('../nightly/fixture.cjs')
const { builds } = require('../../desktop/connect/google-runtime.cjs')
const { hash } = require('node:crypto')
async function test() {
  assert.equal(process.platform, 'darwin')
  const app = fs.realpathSync(process.env.PV_DSH_NEXT)
  assert.equal(path.basename(app), 'DSH NEXT.app')
  const base = path.join(root, 'tmp')
  fs.mkdirSync(base, { recursive: true })
  const home = fs.realpathSync(fs.mkdtempSync(path.join(base, 'pv-desktop-')))
  const dir = path.join(home, 'Applications')
  fs.mkdirSync(dir)
  fs.symlinkSync(app, path.join(dir, 'DSH NEXT.app'))
  const tar = process.env.PV_AGY_TAR && fs.realpathSync(process.env.PV_AGY_TAR)
  const profile = path.join(home, 'profile')
  process.env.HOME = process.env.TMPDIR = home
  process.env.PATH = '/usr/bin:/bin'
  let source
  try {
    for (let launchIndex = 0; launchIndex < 2; launchIndex++) {
      const {
        app: desktop,
        api,
        p,
        click,
        shot,
        errors,
        runtime,
      } = await launch({ home: profile, width: 1180, height: 780 })
      try {
        assert(await desktop.evaluate((_, h) => process.getBuiltinModule('os').homedir() === h, home))
        const status = await api('connect.agentRefresh')
        console.log(
          'Sources',
          status.installed.dshSources.map((v) => [v.label, v.source, v.file.startsWith(app + path.sep)]),
        )
        const entry = status.installed.dshSources.find((v) => v.label?.toUpperCase() === 'DSH NEXT')
        assert(entry && entry.file.startsWith(app + path.sep))
        if (launchIndex) {
          assert.equal(status.installed.dshSource, source)
          break
        }
        await click('设置')
        await click('模型服务')
        await click('DSH')
        if (status.installed.dshSource !== entry.id)
          await p.locator('.pa-dsh select').selectOption(entry.id)
        await p
          .getByText(/DSH NEXT · /i)
          .first()
          .waitFor()
        source = entry.id
        await click('允许本机直连')
        await p.getByText(/已连接，尚未提问/).waitFor({ timeout: 30000 })
        const after = await api('connect.status')
        assert.equal(after.installed.dshSource, source)
        assert(!after.routes.dsh.lastInference)
        console.log('DSH NEXT discovered, ACP connected without inference. Packaged', runtime.packaged)
        await shot(path.join(base, 'dsh-next.png'))
        if (tar) {
          const build = builds['darwin-arm64']
          assert.equal(hash('sha256', fs.readFileSync(tar)), build.sha)
          // Substitute only the download transport and the confirmation
          // dialog. Exercise the actual streaming installer and handshake.
          await desktop.evaluate(
            ({ dialog }, [tar, url]) => {
              dialog.showMessageBox = async () => ({ response: 0 })
              globalThis.fetch = async (input) => {
                if (input !== url) throw Error('Unexpected network')
                const fs = process.getBuiltinModule('fs')
                return new Response(
                  process.getBuiltinModule('stream').Readable.toWeb(fs.createReadStream(tar)),
                )
              }
            },
            [tar, build.url],
          )
          const installed = await api('connect.installGoogle', { allow: true, zh: true })
          assert(
            installed.installed.agySources.some(
              (s) =>
                s.source === 'managed' &&
                s.id === installed.installed.agySource &&
                s.file.startsWith(home + path.sep),
            ),
          )
          await assert.rejects(api('connect.models', { provider: 'agy' }), /Sign in with agy/)
          console.log(
            'Google component pinned, installed in test profile and requested authentication. No sign-in.',
          )
        }
        assert.deepEqual(errors, [])
      } finally {
        await desktop.close()
      }
    }
    console.log('Saved source persisted across restart')
  } finally {
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 3 })
  }
}
test().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
