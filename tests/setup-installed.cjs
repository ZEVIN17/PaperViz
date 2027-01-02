'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { spawnSync } = require('node:child_process')
const assert = require('node:assert/strict')
const { launch } = require('./nightly/fixture.cjs')
const version = require('../package.json').version
function setup(binary, home, lang, code = 0) {
  assert(binary && fs.existsSync(path.resolve(binary)))
  assert(fs.realpathSync(home).startsWith(fs.realpathSync('tmp') + path.sep))
  const nonce = randomUUID().replaceAll('-', '')
  const proc = spawnSync(path.resolve(binary), ['--setup-defaults=' + nonce], {
    timeout: 45000,
    env: { ...process.env, PV_HOME: home, PV_LANG: lang },
    windowsHide: true,
    encoding: 'utf8',
  })
  assert.equal(proc.status, code, proc.error?.message || proc.stderr)
  const receipt = path.join(home, 'default-setup.json')
  const data = fs.existsSync(receipt) ? JSON.parse(fs.readFileSync(receipt, 'utf8')) : null
  if (code !== 0) {
    assert.notEqual(data?.nonce, nonce)
    return
  }
  assert.equal(data.nonce, nonce)
  assert.equal(data.version, version)
  assert.equal(data.ok, true)
  return data
}
module.exports = { setup }
async function verify(lang) {
  fs.mkdirSync('tmp', { recursive: true })
  const home = fs.realpathSync(fs.mkdtempSync(path.resolve('tmp/pv-install-')))
  const binary = process.env.PV_APP
  try {
    const first = setup(binary, home, lang)
    assert.equal(first.library, 'created')
    assert.equal(first.models.chat, null)
    assert(first.message.includes(lang === 'zh' ? 'PaperViz 已安装完成' : 'PaperViz is installed'))
    assert.equal(setup(binary, home, lang).library, 'preserved')
    const { p, app, api, errors } = await launch({ home, lang, skip: false })
    try {
      await p.locator('.pv-mail').waitFor()
      assert.equal(await p.locator('[data-skip-setup]').count(), 0)
      await require('./first-welcome.cjs')(p)
      const init = await api('init')
      assert.equal(init.prefs.welcomePending, undefined)
      assert.equal(init.papers.length, 1)
      assert.equal(init.papers[0].metadata.guideLang, lang)
      assert.equal(init.prefs.introduced, true)
      assert.equal(await p.locator('html').getAttribute('data-theme'), 'system')
      assert.deepEqual(errors, [])
    } finally {
      await app.close()
    }
    fs.writeFileSync(path.join(home, 'location.json'), JSON.stringify(path.join(home, 'absent')))
    setup(binary, home, lang, 2)
    assert(!fs.existsSync(path.join(home, 'absent')))
    console.log(
      lang,
      version,
      'fresh, repeated, direct desk, guide, system theme, missing volume and stale receipt passed',
    )
  } finally {
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 })
  }
}
if (require.main === module)
  verify('zh')
    .then(() => verify('en'))
    .catch((e) => {
      console.error(e)
      process.exitCode = 1
    })
