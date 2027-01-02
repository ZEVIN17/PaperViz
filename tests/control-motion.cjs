// Electron-only input and focus regression. All changes stay in a throwaway profile.
const { _electron } = require('playwright'),
  fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const out = path.resolve('evidence/phase2')
fs.mkdirSync(out, { recursive: true })
async function measure(dir, label, language) {
  const name = label + '-' + language
  const home = fs.mkdtempSync(path.resolve('tmp', 'controls-'))
  const binary = label === 'baseline' ? process.env.PV_PREVIOUS_APP : process.env.PV_APP
  const app = await _electron.launch({
    ...(binary ? { executablePath: binary, args: [] } : { args: [dir] }),
    env: { ...process.env, PV_LANG: language, PV_HOME: home },
  })
  const info = { name, errors: [], cycles: [] }
  try {
    const p = await app.firstWindow()
    if (binary) await require('./app-identity.cjs')(app, info)
    p.setDefaultTimeout(8000)
    p.on('pageerror', (e) => info.errors.push(e.message))
    await p.context().setOffline(true)
    const activate = p.locator('[data-skip-setup]')
    await require('./desktop-window.cjs')(app, p)
    if (await activate.isVisible()) {
      await activate.click()
      await require('./first-welcome.cjs')(p)
    }
    const btn = p
      .getByRole('button', { name: language === 'zh' ? '设置' : 'Settings', exact: true })
      .first()
    await btn.click()
    const target = p.locator('dialog select').first()
    await target.waitFor()
    await p.evaluate(() => {
      const el = document.querySelector('dialog select'),
        frames = []
      window.controlTrace = frames
      function tick(t) {
        const b = el.getBoundingClientRect(),
          css = getComputedStyle(el),
          drop = getComputedStyle(el, '::picker(select)')
        frames.push([
          +t.toFixed(2),
          b.x,
          b.y,
          b.width,
          b.height,
          el.matches(':open'),
          css.outlineWidth,
          drop.opacity,
          drop.scale,
          document.documentElement.dataset.input,
          el.matches(':focus'),
          el.matches(':focus-visible'),
          css.outlineStyle,
          document.activeElement.nodeName,
        ])
        if (frames.length < 900) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    info.mode = await target.evaluate((el) => getComputedStyle(el).appearance)
    const box = await target.boundingBox()
    for (const t of [54, 126, 52, 128, 54]) {
      await p.mouse.click(box.x + 12, box.y + box.height / 2)
      await p.waitForTimeout(t)
      const open = await target.evaluate((el) => el.matches(':open'))
      if (label === 'baseline') {
        info.cycles.push({ open })
        info.trace = await p.evaluate(() => window.controlTrace)
        if (open) await p.keyboard.press('Escape')
        info.dismissedModal = !(await target.isVisible())
        break
      }
      if (open) await p.keyboard.press('Escape')
      await p.waitForTimeout(65)
      if (!(await target.isVisible())) {
        info.dismissedModal = true
        break
      }
      info.cycles.push({
        open,
        closed: await target.evaluate((el) => !el.matches(':open')),
        focused: await target.evaluate((el) => document.activeElement === el),
      })
      if (!(await target.isVisible())) break
    }
    info.trace ??= await p.evaluate(() => window.controlTrace)
    info.movement = Math.max(
      ...info.trace.map((f) =>
        Math.max(...f.slice(1, 5).map((n, i) => Math.abs(n - info.trace[0][i + 1]))),
      ),
    )
    if (label === 'new') {
      assert(info.cycles.length === 5 && info.cycles.every((x) => x.open && x.closed && x.focused))
      assert.equal(info.mode, 'base-select')
      assert.equal(info.movement, 0)
      assert(info.trace.filter((f) => f[5]).every((f) => f[6] === '0px' && f[12] === 'none'))
      await p.keyboard.press('Tab')
      info.outline = await p.evaluate(() => getComputedStyle(document.activeElement).outlineWidth)
      assert.equal(info.outline, '2px')
      await p.keyboard.press('Shift+Tab')
      await p.keyboard.press('Space')
      await p.waitForTimeout(280)
      const root = p
        .locator('dialog p')
        .filter({ hasText: /[\\/]Library/ })
        .first()
      await p.screenshot({
        mask: [root],
        maskColor: '#a79988',
        path: path.join(out, name + '.png'),
        scale: 'css',
      })
      await p.keyboard.press(language === 'zh' ? 'End' : 'Home')
      await p.keyboard.press('Enter')
      await p.waitForFunction(
        (expected) => document.documentElement.lang === expected,
        language === 'zh' ? 'en' : 'zh',
      )
      info.changedLanguage = true
      await p.keyboard.press('Escape')
      info.returned = await p.evaluate(() => document.activeElement.getAttribute('aria-label'))
      assert(info.returned)
    }
    assert.equal(info.errors.length, 0)
    info.passed = true
  } finally {
    fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(info, null, 1) + '\n')
    console.log(name, info.mode, info.cycles, info.movement, info.outline, info.returned)
    await app.close()
  }
}
;(async () => {
  for (const lang of ['en', 'zh']) {
    if (!process.argv.includes('--new') && (process.env.PV_PREVIOUS_APP || process.env.PV_PREV_PROJECT))
      await measure(path.resolve(process.env.PV_PREV_PROJECT || '.'), 'baseline', lang)
    await measure(process.cwd(), 'new', lang)
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
