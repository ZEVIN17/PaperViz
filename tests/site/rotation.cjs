'use strict'
const sourceOnly = process.argv.includes('--source')
const siteDir = sourceOnly
  ? 'site/.env-qa/source'
  : process.argv.includes('--published')
    ? 'public'
    : 'site/dist'
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const hero = '#reader'
const setup = '.setup-tour'
const url = (file) => pathToFileURL(path.resolve(siteDir, file)).href
const expected = { [hero]: ['note', 'desk', 'vision'], [setup]: ['welcome', 'space', 'agent'] }
async function check(page, selector, index, auto) {
  const section = page.locator(selector)
  assert.equal(await section.getAttribute('data-auto'), String(auto))
  assert.equal(
    await section.locator('[data-pick][aria-pressed=true]').getAttribute('data-pick'),
    String(index),
  )
  assert.equal(
    await section.locator('.scene:not([inert]) a').getAttribute('data-shot'),
    expected[selector][index],
  )
  const frames = await section
    .locator('[data-frame]:not([aria-hidden=true]):not([inert])')
    .evaluateAll((els) => els.map((el) => Number(el.dataset.frame)))
  assert.deepEqual(frames, selector === hero ? [index, index, index] : [index])
}
async function timer(page, selector, state) {
  await page.waitForFunction(
    ([s, value]) =>
      document.querySelector(s + ' [aria-pressed=true] span').getAnimations()[0]?.playState === value,
    [selector, state],
    { timeout: 3000 },
  )
}
async function cycle(page, selector) {
  await timer(page, selector, 'running')
  const duration = await page.locator(selector + ' [aria-pressed=true] span').evaluate((b) => {
    const a = b.getAnimations()[0]
    const duration = a.effect.getTiming().duration
    a.currentTime = duration - 80
    return duration
  })
  await page.waitForSelector(selector + ' [data-pick="1"][aria-pressed=true]', { timeout: 2500 })
  await check(page, selector, 1, true)
  assert.equal(duration, 3000, selector + ' slideshow interval')
  return duration
}

// Reverse the actual CSS transitions in the same frame, at both normal and slow speed.
async function reverse(page, speed, at) {
  const style = await page.addStyleTag({
    content: '#reader [data-frame]{transition-duration:' + 260 * speed + 'ms !important}',
  })
  const measures = await page.locator(hero).evaluate(async (section, at) => {
    const button = (i) => section.querySelector('[data-pick="' + i + '"]')
    const nodes = [...section.querySelectorAll('[data-frame="1"]')]
    const sample = () =>
      nodes.flatMap((el) => {
        const s = getComputedStyle(el)
        return [Number(s.opacity), new DOMMatrix(s.transform).m42]
      })
    const settle = async () => {
      sample()
      await Promise.all(nodes.flatMap((el) => el.getAnimations().map((a) => a.finished)))
    }
    button(0).click()
    await settle()
    button(1).click()
    sample()
    const transition = nodes[0].getAnimations().find((a) => a.transitionProperty === 'opacity')
    if (!transition) throw Error('missing headline transition')
    for (const node of nodes)
      for (const a of node.getAnimations()) {
        a.currentTime = a.effect.getTiming().duration * at
      }
    const before = sample()
    button(0).click()
    const after = sample()
    await settle()
    return {
      alpha: before[0],
      jump: Math.max(...before.map((v, i) => Math.abs(v - after[i]))),
      end: sample(),
    }
  }, at)
  await style.evaluate((el) => el.remove())
  assert(measures.alpha > 0 && measures.alpha < 1, JSON.stringify(measures))
  assert(measures.jump < 0.01, JSON.stringify(measures))
  assert.deepEqual(measures.end, [0, 8, 0, 8, 0, 0])
  await check(page, hero, 0, false)
  return { speed, at, jump: measures.jump }
}

async function desktop(browser) {
  const p = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'no-preference',
  })
  await p.goto(url('index.html'))
  await p.mouse.move(2, 3)
  await check(p, hero, 0, true)
  const cta = () => p.locator('#reader .actions').boundingBox()
  const start = await cta()
  const heroMs = await cycle(p, hero)
  assert.deepEqual(await cta(), start)
  await p.locator('.hero-art').hover()
  await timer(p, hero, 'paused')
  await p.mouse.move(2, 3)
  await timer(p, hero, 'running')
  await p.locator(setup).evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await timer(p, hero, 'paused')
  const setupMs = await cycle(p, setup)
  await p.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }))
  await timer(p, setup, 'paused')
  await timer(p, hero, 'running')
  const toggle = p.locator('#reader .rotate')
  await toggle.click()
  await check(p, hero, 1, false)
  await toggle.click()
  await check(p, hero, 1, true)
  await p.locator('#reader [data-pick="2"]').click()
  await check(p, hero, 2, false)
  const reversals = []
  for (const speed of [1, 3]) for (const at of [0.3, 0.7]) reversals.push(await reverse(p, speed, at))
  await p.evaluate(() => {
    for (const i of [1, 2, 0, 1, 2]) document.querySelector('#reader [data-pick="' + i + '"]').click()
  })
  await check(p, hero, 2, false)
  assert.deepEqual(await cta(), start)
  await p.locator('#reader [data-pick="2"]').press('ArrowRight')
  await check(p, hero, 0, false)
  await p.keyboard.press('End')
  await check(p, hero, 2, false)
  await p.close()
  return { heroMs, setupMs, reversals }
}
async function touch(browser) {
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  })
  await p.goto(url('en.html'))
  await check(p, hero, 0, false)
  await check(p, setup, 0, false)
  const { x, y, width, height } = await p.locator('.hero-art').boundingBox()
  const client = await p.context().newCDPSession(p)
  for (const [i, k] of [0.8, 0.6, 0.45, 0.3, 0.2].entries()) {
    await client.send('Input.dispatchTouchEvent', {
      type: i ? 'touchMove' : 'touchStart',
      touchPoints: [{ x: x + k * width, y: y + height / 2 }],
    })
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await check(p, hero, 1, false)
  assert.equal(await p.locator('#viewer').isVisible(), false)
  assert.equal(
    await p
      .locator('.headline')
      .first()
      .evaluate((el) => el.getAnimations().length),
    0,
  )
  await p.close()
}
;(async () => {
  const executablePath = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
  ].find((f) => fs.existsSync(f))
  const browser = await chromium.launch({ executablePath })
  try {
    const results = await desktop(browser)
    await touch(browser)
    const report = {
      browser: browser.version(),
      ...results,
      checks: [
        'auto',
        'hover',
        'visibility',
        'pause',
        'resume',
        'interrupt',
        'rapid changes',
        'arrows',
        'reduced motion',
        'swipe',
      ],
      passed: true,
    }
    fs.mkdirSync('evidence/vzero/site', { recursive: true })
    fs.writeFileSync('evidence/vzero/site/rotation.json', JSON.stringify(report, null, 2) + '\n')
    console.log(report)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
