'use strict'
const test = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const assert = require('node:assert/strict')
const { DatabaseSync } = require('node:sqlite')
const { hash } = require('node:crypto')
const { initialize, flag, notification } = require('../desktop/setup-defaults.cjs')
const version = require('../package.json').version
function profile(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-defaults-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 }))
  t.mock.method(require('../desktop/connect/libraries.cjs'), 'discoverLibraries', async () => ({
    vaults: [],
    obsidian: false,
    zotero: false,
  }))
  return { home, locale: 'zh-CN', version, electron: {}, nonce: 'f'.repeat(32) }
}
test('default setup flag never comes from a PDF or citation', () => {
  assert.equal(flag(['--setup-defaults']), '')
  assert.equal(flag(['--setup-defaults=' + '2'.repeat(32)]), '2'.repeat(32))
  for (const args of [
    ['--setup-defaults=../../x'],
    ['paperviz://open?--setup-defaults'],
    ['--setup-defaults', 'a.pdf'],
    ['paperviz://x', '--setup-defaults'],
  ])
    assert.equal(flag(args), null)
})
for (const locale of ['zh-CN', 'en-US'])
  test('first launch follows ' + locale + ' with one intact guide and no account', async (t) => {
    const conf = { ...profile(t), locale }
    const first = await initialize(conf)
    assert.equal(first.library, 'created')
    assert.deepEqual(first.models, { translation: null, chat: null })
    assert.match(first.message, locale.startsWith('zh') ? /尚未配置/ : /not configured/)
    const file = path.join(conf.home, 'Library/library.sqlite')
    const db = new DatabaseSync(file, { readOnly: true })
    try {
      const prefs = JSON.parse(db.prepare("SELECT value FROM settings WHERE key='prefs'").get().value)
      assert.deepEqual(prefs, { introduced: true, welcomePending: true })
      const papers = db.prepare('SELECT * FROM papers').all()
      assert.equal(papers.length, 1)
      const paper = papers[0]
      assert.equal(JSON.parse(paper.metadata).guideLang, locale.slice(0, 2))
      assert.equal(
        hash('sha256', fs.readFileSync(path.join(conf.home, 'Library/originals', paper.id + '.pdf'))),
        paper.id,
      )
    } finally {
      db.close()
    }
    const digest = hash('sha256', fs.readFileSync(file))
    const second = await initialize({ ...conf, locale: 'en-GB' })
    assert.equal(second.library, 'preserved')
    assert.equal(hash('sha256', fs.readFileSync(file)), digest)
    assert.equal(fs.existsSync(path.join(conf.home, 'connections/providers.json')), false)
    assert.equal(fs.existsSync(path.join(conf.home, 'inbox.json')), false)
  })
test('using an external library preserves separate defaults, keys, pauses and files', async (t) => {
  const options = profile(t)
  await initialize(options)
  const { home } = options
  const move = path.join(home, 'external')
  fs.renameSync(path.join(home, 'Library'), move)
  fs.writeFileSync(path.join(home, 'location.json'), JSON.stringify(move))
  const entry = path.join(home, 'connections/providers.json')
  const data = JSON.stringify({
    provider: 'api',
    translation: 'api',
    api: { base: 'https://example.invalid/v1', model: 'Chat-Pro', secret: 'DONT_LEAK' },
    choices: { api: { model: 'Chat-Pro', effort: 'high' } },
    translationChoices: { api: { model: 'Translation-Lite', effort: 'low' } },
    vault: 'personal-vault',
  })
  fs.writeFileSync(entry, data)
  const sync = path.join(home, 'connections/zotero-sync.json')
  fs.writeFileSync(sync, '{"paused":true}')
  const result = await initialize(options)
  assert.equal(result.library, 'preserved')
  assert.equal(result.models.chat.model, 'Chat-Pro')
  assert.equal(result.models.translation.model, 'Translation-Lite')
  assert.match(result.message, /Translation-Lite（低强度）.*Chat-Pro（高强度）/)
  assert.doesNotMatch(JSON.stringify(result), /example|DONT_LEAK|personal-vault/)
  assert.equal(fs.readFileSync(entry, 'utf8'), data)
  assert.equal(fs.readFileSync(sync, 'utf8'), '{"paused":true}')
  assert.equal(fs.existsSync(path.join(home, 'Library')), false)
})
test('unsupported, unreadable, offline and incomplete libraries are never replaced', async (t) => {
  const args = profile(t)
  const ptr = path.join(args.home, 'location.json')
  fs.writeFileSync(ptr, JSON.stringify(path.join(args.home, 'offline')))
  await assert.rejects(initialize(args))
  fs.writeFileSync(ptr, 'bad')
  await assert.rejects(initialize(args))
  fs.unlinkSync(ptr)
  const lib = path.join(args.home, 'Library')
  fs.mkdirSync(lib)
  fs.mkdirSync(path.join(lib, 'originals'))
  fs.writeFileSync(path.join(lib, 'originals', 'paper.pdf'), 'original')
  await assert.rejects(initialize(args))
  const db = new DatabaseSync(path.join(lib, 'library.sqlite'))
  db.exec('PRAGMA user_version=99')
  db.close()
  await assert.rejects(initialize(args))
  assert.equal(fs.readFileSync(path.join(lib, 'originals/paper.pdf'), 'utf8'), 'original')
  assert(!fs.existsSync(path.join(args.home, 'default-setup.json')))
})
test('single completion distinguishes default, unavailable and selected models', () => {
  const text = notification(
    { translation: { provider: 'WorkBuddy', model: 'default', effort: '' }, chat: null },
    true,
  )
  assert.match(text, /^\*\*PaperViz 已安装完成。\*\*/u)
  assert.match(text, /WorkBuddy 默认模型（默认强度）/)
  assert.match(text, /问答服务尚未配置/)
  assert.match(text, /Star🌟/)
  assert.equal(text.split('\n\n').length, 5)
})
