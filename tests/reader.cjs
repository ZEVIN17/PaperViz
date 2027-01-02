const { openPractice, practiceOnly, practiceBook } = require('./practice.cjs')
const { _electron } = require('playwright'),
  fs = require('fs'),
  path = require('path'),
  assert = require('node:assert/strict'),
  { hash } = require('../desktop/store.cjs')
const bin = process.env.PV_APP
const screenshots = bin ? 'evidence/screens' : 'tmp/e2e-dev-screens'
fs.mkdirSync(screenshots, { recursive: true })
fs.mkdirSync('tmp', { recursive: true })
const home = fs.mkdtempSync(path.resolve('tmp', 'e2e-')),
  vault = path.join(home, '文献摘录')
fs.mkdirSync(vault)
const ticket = {
  time: new Date().toISOString(),
  platform: process.platform,
  packaged: !!bin,
  screens: {},
  checks: [],
  errors: [],
  network: [],
}
const ok = (s) => {
  console.log('ok', s)
  ticket.checks.push(s)
}
let app,
  p,
  lang = 'en'
async function start() {
  app = await _electron.launch({
    ...(bin ? { executablePath: bin, args: [] } : { args: ['.'] }),
    env: { ...process.env, PV_HOME: home, PV_LANG: lang },
  })
  p = await app.firstWindow({ timeout: 12000 })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 840))
  p.setDefaultTimeout(6800)
  p.on('pageerror', (e) => {
    console.log(e.message)
    ticket.errors.push(e.message)
  })
  p.on('request', (r) => {
    if (/^https?:/.test(r.url())) ticket.network.push(new URL(r.url()).origin)
  })
  const a = await app.evaluate(({ app }) => ({
    version: app.getVersion(),
    packaged: app.isPackaged,
    dir: app.getAppPath(),
  }))
  assert.equal(a.packaged, !!bin)
  ticket.version = a.version
  if (bin) {
    const asar = hash(fs.readFileSync(a.dir))
    if (ticket.asar) assert.equal(asar, ticket.asar)
    ticket.asar = asar
  }
  await p.context().setOffline(true)
  await require('./desktop-window.cjs')(app, p)
  const skip = p.locator('[data-skip-setup]')
  if (await skip.isVisible()) {
    await skip.click()
    // The public download check also runs against the previous release before Pages switches.
    if (Number(a.version.split('.')[0]) >= 1) await require('./first-welcome.cjs')(p)
  }
  await p.locator('.pv-welcome').waitFor({ state: 'hidden' })
  await app.evaluate(({ dialog }, dir) => {
    dialog.showSaveDialog = async (_win, options) => ({
      filePath: dir + '/' + options.defaultPath,
      canceled: false,
    })
    dialog.showOpenDialog = async () => ({ filePaths: [dir + '/文献摘录'], canceled: false })
  }, home)
}
const btn = (s) => p.getByRole('button', { name: s, exact: true }).first()
const tool = (k) => p.locator('[data-tool="' + k + '"]')
const click = (s) => btn(s).click()
const api = (op, d) => p.evaluate(([op, d]) => window.pv.call(op, d), [op, d])
const ready = async (n = 1) => p.locator('.page[data-ready=true][data-page="' + n + '"]').waitFor()
const screenshot = async (name) => {
  await p.evaluate(() => document.fonts.ready)
  if (await p.locator('.toast').isVisible())
    await p
      .locator('.toast')
      .click()
      .catch(() => {})
  await p.mouse.move(10, 15)
  await p.waitForTimeout(340)
  const file = name + '.png'
  const bytes = await p.screenshot({ path: path.join(screenshots, file), scale: 'css' })
  ticket.screens[file] = hash(bytes)
}
const waitFile = async (ext) => {
  for (let i = 0; i < 160; i++) {
    let a = fs.readdirSync(home).find((f) => f.endsWith(ext))
    if (a) return path.join(home, a)
    await p.waitForTimeout(150)
  }
  throw Error('Missing ' + ext)
}
async function select(chars) {
  await p.evaluate((n) => {
    let el = [...document.querySelectorAll('.page[data-page="1"] span')].find((s) =>
      s.textContent.includes('A return anchor'),
    )
    let range = new Range()
    range.setStart(el.firstChild, 0)
    range.setEnd(el.firstChild, n)
    let s = getSelection()
    s.removeAllRanges()
    s.addRange(range)
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
  }, chars)
  await p.locator('.selection').waitFor()
}
async function run() {
  await start()
  ok('start with isolated application data')
  await screenshot('en-welcome')
  await openPractice(p)
  await ready()
  await tool('translate').click()
  await click('Paper')
  await p.getByRole('button',{name:'Bilingual PDF',exact:true}).waitFor()
  await screenshot('en-reader')
  await click('简体中文')
  await screenshot('zh-reader')
  await click('English')
  await click('Bilingual PDF')
  let out = await waitFile('.pdf')
  let doc = await require('pdf-lib').PDFDocument.load(fs.readFileSync(out))
  assert.equal(doc.getPageCount(), 4)
  ok('bilingual export keeps 4 source leaves')
  await select(1)
  await click('Gold highlight')
  await p.locator('.mark').first().waitFor()
  await click('Undo mark')
  await select(34)
  await click('Quote in notes')
  await p.locator('.editor blockquote a').waitFor()
  await p.keyboard.insertText('The outcome is time, not comprehension. 核')
  await tool('vision').click()
  await p.locator('.crop img').waitFor()
  await click('Pin')
  await screenshot('en-figure')
  await tool('note').click()
  assert.match(await p.locator('.editor').innerText(), /核/)
  await screenshot('en-notes')
  ok('one character, quote, immediate switch and figure pin')
  await click('Export and history')
  await click('Markdown')
  let md = fs.readFileSync(await waitFile('.md'), 'utf8')
  assert(md.includes('paperviz://open/') && md.includes('核'))
  ok('Markdown citation')
  await click('Export and history')
  await click('PDF')
  await waitFile('Reading notes.pdf')
  ok('notes PDF')
  await click('Obsidian')
  await click('Choose vault')
  await p.getByText('Test', { exact: true }).first().waitFor()
  await click('Close')
  await click('Obsidian')
  await click('Write to Obsidian')
  await p.locator('dialog').waitFor({ state: 'detached' })
  const note = path.join(
    vault,
    fs.readdirSync(vault).find((f) => f.endsWith('.md')),
  )
  fs.appendFileSync(note, '\n手写区\n')
  await p.locator('.editor').click()
  await p.keyboard.press('Control+End')
  await p.keyboard.insertText('返')
  await click('Obsidian')
  await click('Write to Obsidian')
  await p.locator('dialog').waitFor({ state: 'detached' })
  let v = fs.readFileSync(note, 'utf8')
  assert(v.includes('手写区') && v.includes('返'))
  ok('vault patch preserves unrelated handwritten text')
  await tool('note').click()
  await p.locator('.pageNav input').fill('3')
  await p.locator('.pageNav input').press('Enter')
  await ready(3)
  await p.waitForTimeout(360)
  await click('Back to desk')
  await click('New collection')
  await p.locator('dialog input').fill('Reading studies')
  await click('Save')
  await p.locator('.folder b').filter({ hasText: 'Reading studies' }).waitFor()
  await click('New collection')
  await p.locator('dialog input').fill('方法与证据')
  await click('Save')
  await p.locator('.folder b').filter({ hasText: '方法与证据' }).waitFor()
  await practiceBook(p).getByRole('button', { name: 'Manage paper', exact: true }).click()
  await p.locator('dialog select').selectOption({ label: 'Reading studies' })
  await click('Save')
  await screenshot('en-desk')
  await click('简体中文')
  await screenshot('zh-desk')
  await click('English')
  await click('Switch appearance')
  await screenshot('dark-desk')
  await app.close()
  app = null
  await start()
  await practiceBook(p).locator('.cover').click()
  await ready(3)
  assert.equal(await p.locator('.pageNav input').inputValue(), '3')
  await tool('note').click()
  assert.match(await p.locator('.editor').innerText(), /返/)
  await screenshot('dark-reader')
  ok('restart, page and draft restored')
  await click('Back to desk')
  const initial = (await api('list')).papers
  await openPractice(p)
  await ready(3)
  const merged = (await api('list')).papers
  assert.deepEqual(merged.map((x) => x.id).sort(), initial.map((x) => x.id).sort())
  const sample = practiceOnly(merged)
  ok('external file and identical-content deduplication')
  await click('Back to desk')
  await api('backup')
  let copy = JSON.parse(
    fs.readFileSync(await waitFile(new Date().toISOString().slice(0, 10) + '.json'), 'utf8'),
  )
  assert(copy.originals[sample.id])
  ok('backup export with original')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(760, 560))
  await practiceBook(p).locator('.cover').click()
  await p.locator('.editor').waitFor()
  await tool('vision').click()
  await screenshot('small-window')
  await click('Close pane')
  assert.equal(ticket.network.length, 0)
  assert.deepEqual(ticket.errors, [])
  ok('offline, narrow window and zero renderer errors')
  ticket.passed = true
}
run()
  .catch(async (e) => {
    ticket.failure = e.message.split('\n')[0]
    console.error(e)
    if (p && !p.isClosed()) {
      console.log((await p.locator('body').innerText()).slice(-800))
      await p.screenshot({ path: path.join(home, 'failure.png') })
      console.log(home)
    }
    process.exitCode = 1
  })
  .finally(async () => {
    if (app) await app.close()
    fs.mkdirSync('evidence/nightly/release', { recursive: true })
    fs.writeFileSync(
      'evidence/nightly/release/' + (bin ? 'installed' : 'dev') + '-reader.json',
      JSON.stringify(ticket, null, 2),
    )
  })
