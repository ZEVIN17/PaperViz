const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { createNews, request, url } = require('../desktop/news.cjs')
const { compare, notices, catalog, visible, releases, packageNames } = require('../desktop/news-format.cjs')
const example = require('../site/news.example.json')
const time = Date.parse('2027-01-10T12:00:00Z')
const label = require('../desktop/version-label.cjs')
const base = require('../public/catalog.json')
function feed(version = '1.10.0') {
  return {
    ...base,
    version,
    downloads: packageNames(version).map((name) => ({
      name,
      url: releases + '/download/' + label.tag(version) + '/' + name,
      hash: 'a'.repeat(64),
    })),
    news: structuredClone(example),
  }
}
test('stable release ordering, trusted URLs and exact file types only', () => {
  assert(compare('1.10.0', '1.9.9') > 0)
  for (const version of ['1.0.0-rc1', '1.0', '1.00.0', '../1', '1.0.0\n'])
    assert.throws(() => compare(version, '1.0.0'))
  assert(catalog(base))
  for (const patch of [{ repo: 'elsewhere' }, { downloads: [] }, { missing: ['bad'] }])
    assert.throws(() => catalog({ ...feed(), ...patch }))
  for (const patch of [{ url: 'https://example.invalid' }, { hash: 'x' }, { name: 'file.cmd' }]) {
    const value = feed()
    Object.assign(value.downloads[0], patch)
    assert.throws(() => catalog(value))
  }
})
test('closed bilingual schema, deduplication, expiry and targeting', () => {
  const item = example.items[0]
  for (const patch of [
    { action: 'install' },
    { url: 'x' },
    { en: null },
    { zh: { title: 'ok', body: '<script>' } },
    { id: 'x.y' },
    { max: '0.9.9' },
    { until: '2027-02-31T00:00:00Z' },
  ])
    assert.throws(() => notices({ ...example, items: [{ ...item, ...patch }] }))
  assert.throws(() => notices({ ...example, items: [item, item] }))
  assert(visible(item, '1.0.0', time))
  assert(!visible(item, '0.6.0', time))
  assert(!visible(item, '1.0.0', Date.parse(item.until)))
})
function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-news-'))
  const state = {
    home,
    current: '1.0.0',
    value: feed(),
    count: 0,
    opened: [],
    time,
    send() {},
    now: () => state.time,
    open: (u) => state.opened.push(u),
    load: async () => {
      state.count++
      return state.value
    },
  }
  let app
  state.start = () => {
    app?.close()
    app = createNews(state)
    state.startup = app.startup
  }
  state.start()
  state.call = (action, extra = {}) => app.invoke({ action, ...extra })
  t.after(() => {
    app.close()
    fs.rmSync(home, { force: true, recursive: true })
  })
  return state
}
test('manual checks and reads survive restart, stale and withdrawn notices disappear', async (t) => {
  const f = fixture(t),
    { call } = f
  assert(!('auto' in (await call('status'))))
  assert.equal(f.count, 0)
  const id = 'notice:' + example.items[0].id
  assert.deepEqual((await call('check')).items, example.items)
  await call('read', { id })
  f.start()
  assert((await call('status')).read.includes(id))
  f.value = feed()
  f.value.news = { schema: 1, revision: 3, items: [] }
  assert.deepEqual((await call('check')).items, [])
  f.value = feed()
  assert((await call('check')).error)
  assert.deepEqual((await call('status')).items, [])
  f.time += 8 * 86400000
  assert.equal((await call('status')).update, null)
})
test('ignore and snooze are version-specific, open only a current release page', async (t) => {
  const f = fixture(t),
    { call } = f
  const { version } = (await call('check')).update
  await assert.rejects(call('open', { version: 'other' }))
  await call('open', { version, url: 'https://example.invalid' })
  assert.deepEqual(f.opened, [releases + '/tag/' + label.tag(version)])
  assert((await call('later', { version })).update.later)
  f.time += 86400001
  assert(!(await call('status')).update.later)
  await call('ignore', { version })
  f.start()
  assert((await call('status')).update.ignored)
  f.value = feed('2.0.0')
  assert(!(await call('check')).update.ignored)
})
test('automatic check is delayed, daily, coalesced and cached across restarts', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const f = fixture(t)
  assert.equal(f.count, 0)
  t.mock.timers.tick(12000)
  assert.equal(f.count, 1)
  await f.call('check')
  assert.equal(f.count, 1)
  f.start()
  t.mock.timers.tick(65000)
  assert.equal(f.count, 1)
  f.time += 86400001
  t.mock.timers.tick(60000)
  assert.equal(f.count, 2)
})
test('one fixed endpoint without credentials, rejects oversized and redirected responses', async (t) => {
  let response
  t.mock.method(global, 'fetch', async (target, options) => {
    assert.equal(target, url)
    assert.equal(options.credentials, 'omit')
    assert.equal(options.redirect, 'error')
    return response
  })
  for (response of [new Response('x'.repeat(65537)), new Response('', { status: 302 })])
    await assert.rejects(request())
  response = new Response(JSON.stringify(feed()))
  assert.equal((await request()).version, '1.10.0')
})

test('recovering a connector clears only its own read markers', async (t) => {
  const { call } = fixture(t)
  for (const id of ['local:vault:offline', 'local:zotero:paused']) await call('read', { id })
  const next = await call('resolved', { id: 'vault' })
  assert.deepEqual(next.read, ['local:zotero:paused'])
})
test('a failed automatic check does not retry on every restart', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const f = fixture(t)
  f.value = {}
  t.mock.timers.tick(12000)
  await f.call('status')
  f.start()
  t.mock.timers.tick(12000)
  assert.equal(f.count, 1)
})
test('published site requires the approved version, channel, hashes and URLs of both installers', async () => {
  const { published } = require('../scripts/release-check.cjs')
  const version = require('../package.json').version
  const { downloads } = feed(version)
  assert.equal(label('1.0.0'), 'V1.0')
  assert.equal(label.tag('1.0.0'), 'v1.0')
  assert.equal(label.tag('0.6.0'), 'v0.6.0')
  const release = {
    tag_name: label.tag(version),
    published_at: new Date().toISOString(),
    draft: false,
    prerelease: false,
    assets: downloads.map((d) => ({
      name: d.name,
      state: 'uploaded',
      digest: 'sha256:' + d.hash,
      browser_download_url: d.url,
    })),
  }
  release.assets.push({
    name: 'SHA256SUMS.txt',
    state: 'uploaded',
    digest:
      'sha256:' +
      require('node:crypto').hash('sha256', downloads.map((d) => d.hash + '  ' + d.name + '\n').join('')),
    browser_download_url: downloads[0].url.replace(downloads[0].name, 'SHA256SUMS.txt'),
  })
  const run = (patch = {}) => published(downloads, async () => Response.json({ ...release, ...patch }))
  await run()
  for (const patch of [
    { draft: true },
    { prerelease: true },
    { tag_name: 'v0.6.0' },
    { assets: release.assets.slice(1) },
    { assets: release.assets.slice(0, -1) },
    { assets: release.assets.map((a) => ({ ...a, digest: null })) },
    { assets: release.assets.map((a) => ({ ...a, browser_download_url: 'https://example.invalid' })) },
  ])
    await assert.rejects(run(patch))
})

test('Windows download verification spans deployment lag without trusting filenames or tags', () => {
  const { target } = require('../scripts/windows-download.cjs')
  const version = require('../package.json').version
  assert.equal(target(null, base, version).version, base.version)
  const file = feed(version).downloads[1]
  const release = {
    draft: false,
    prerelease: false,
    published_at: new Date().toISOString(),
    tag_name: label.tag(version),
    assets: [
      { state: 'uploaded', name: file.name, digest: 'sha256:' + file.hash, browser_download_url: file.url },
    ],
  }
  assert.deepEqual(target(release, base, version), { ...file, version })
  for (const patch of [
    { draft: true },
    { tag_name: 'other' },
    { assets: [] },
    { assets: [{ ...release.assets[0], digest: null }] },
  ])
    assert.throws(() => target({ ...release, ...patch }, base, version))
})

test('independent staging adds and withdraws notices without replacing the stable downloads', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-stage-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  for (const name of ['public', 'site']) fs.mkdirSync(path.join(dir, name))
  const target = path.join(dir, 'public/catalog.json')
  const read = () => JSON.parse(fs.readFileSync(target))
  const original = {
    ...base,
    highlights: { zh: ['在书桌查看更新。'], en: ['Check for updates on your desk.'] },
    news: { schema: 1, revision: 1, items: [] },
  }
  fs.writeFileSync(target, JSON.stringify(original))
  const run = (mode, news) => {
    fs.writeFileSync(path.join(dir, 'site/news.json'), JSON.stringify(news))
    return require('node:child_process').execFileSync(
      process.execPath,
      [require.resolve('../scripts/news.cjs'), mode],
      { cwd: dir, encoding: 'utf8', stdio: 'pipe' },
    )
  }
  const value = { ...example, revision: 2 }
  const preview = run('preview', value)
  for (const item of example.items) {
    assert(preview.includes(item.zh.title))
    assert(preview.includes(item.en.body))
    assert(preview.includes([...item.zh.body].length + '/50'))
  }
  assert(preview.includes('Zotero 同步已暂停'))
  assert(preview.includes('Resume sync'))
  const version = label(require('../package.json').version)
  assert(preview.includes('PaperViz ' + version + ' 已发布'))
  assert(preview.includes('Welcome to PaperViz ' + version))
  assert.deepEqual(read(), original)
  run('stage', value)
  assert.deepEqual(read(), { ...original, news: value })
  assert.throws(() => run('stage', { ...value, items: [] }))
  assert.deepEqual(read().news, value)
  run('stage', { ...value, revision: 3, items: [] })
  assert.deepEqual(read().downloads, original.downloads)
  assert.deepEqual(read().news.items, [])
})

test('release and welcome copy are separate bilingual lists with the same length rules', () => {
  const { releaseGuide, highlights } = require('../desktop/news-format.cjs')
  const current = releaseGuide(require('../package.json').version)
  assert.deepEqual(catalog({ ...feed(), highlights: current.update }).highlights, current.update)
  assert.throws(() => catalog({ ...feed(), highlights: current }))
  assert.equal(highlights(current.intro), current.intro)
  const v1 = releaseGuide('1.0.0')
  assert.notDeepEqual(v1.intro.zh, v1.update.zh)
  assert.notDeepEqual(v1.intro.en, v1.update.en)
  assert.throws(() => releaseGuide('888.0.0'))
  const one = { zh: ['书桌中点 Zotero。'], en: ['Choose Zotero on the desk.'] }
  for (const patch of [
    { zh: [] },
    { en: ['Visit https://bad.test'] },
    { url: 'open' },
    { en: ['<img>'] },
    { zh: ['好'.repeat(51)] },
    { zh: ['好'.repeat(26), '书'.repeat(25)], en: ['one', 'two'] },
    { zh: ['一', '二', '三', '四'], en: ['one', 'two', 'three', 'four'] },
    { zh: ['一', '二'] },
    { zh: ['新版', '新版'], en: ['new', 'new'] },
  ])
    assert.throws(() => highlights({ ...one, ...patch }))
})

test('the body has its full allowance regardless of the title, including supplementary characters', () => {
  for (const kind of ['announcement', 'tip']) {
    const withBody = (body, english = 'e'.repeat(220)) =>
      notices({
        ...example,
        items: [
          {
            ...example.items[0],
            kind,
            zh: { title: '让笔记回到原文', body },
            en: { title: 'Back to the source', body: english },
          },
        ],
      })
    assert(withBody('文'.repeat(50)))
    assert(withBody('𠮷'.repeat(50)))
    assert.throws(() => withBody('文'.repeat(51)))
    assert.throws(() => withBody('文', 'e'.repeat(221)))
    assert.throws(() => withBody('https://example.invalid'))
  }
})

test('local tasks give a short next step and only a paused local Zotero connection can resume', () => {
  const { localCopy } = require('../desktop/inbox-copy.cjs')
  for (const key of ['zotero', 'vault']) {
    for (const code of ['paused', 'offline', 'conflict', 'review', 'approval']) {
      for (const web of [true, false]) {
        const zh = localCopy(key, code, 'zh', { web })
        const en = localCopy(key, code, 'en', { web })
        assert(zh.title && zh.body && [...zh.body].length <= 50)
        assert(en.title && en.body && [...en.body].length <= 220)
        assert.equal(!!zh.resume, key === 'zotero' && code === 'paused' && !web)
        assert.equal(zh.resume, en.resume)
      }
    }
  }
  assert.match(localCopy('zotero', 'offline', 'zh', { error: 'storage' }).body, /附件目录/)
  for (const action of ['resume', 'sync', 'zotero', 'install']) {
    assert.throws(() => notices({ ...example, items: [{ ...example.items[0], action }] }))
  }
})

test('only new, public, unread items pop on the next launch, once even if closed quickly', async (t) => {
  const f = fixture(t)
  const { call } = f
  const notice = 'notice:' + example.items[0].id
  const { update } = await call('check')
  assert.deepEqual(f.startup(), [])
  await call('read', { id: notice })
  f.start()
  const ids = f.startup()
  assert.deepEqual(ids, [update.id, ...example.items.slice(1).map((i) => 'notice:' + i.id)])
  assert(!ids.some((id) => id.startsWith('intro:') || id.startsWith('local:')))
  await call('presented', { ids })
  assert.deepEqual((await call('status')).read, [notice])
  f.start()
  assert.deepEqual(f.startup(), [])
  await call('later', { version: update.version })
  f.start()
  assert.deepEqual(f.startup(), [])
  f.time += 86400001
  assert.deepEqual(f.startup(), [])
  f.start()
  assert.deepEqual(f.startup(), [update.id])
  await call('ignore', { version: update.version })
  f.start()
  assert.deepEqual(f.startup(), [])
  f.value = feed('2.0.0')
  await call('check')
  assert.deepEqual(f.startup(), [])
  f.start()
  assert.deepEqual(f.startup(), ['release:2.0.0'])
  f.time += 8 * 86400000
  f.start()
  assert.deepEqual(f.startup(), [])
  await call('project', { url: 'https://example.invalid' })
  assert.deepEqual(f.opened, ['https://github.com/ZEVIN17/PaperViz'])
})
test('a withdrawn notice cannot be presented and a pending launch can be deferred', async (t) => {
  const f = fixture(t)
  f.value = feed('1.0.0')
  await f.call('check')
  f.start()
  const ids = f.startup()
  assert(ids.length > 0)
  f.start()
  assert.deepEqual(f.startup(), ids)
  f.value.news = { schema: 1, revision: 10, items: [] }
  await f.call('check')
  assert.deepEqual(f.startup(), [])
  await f.call('presented', { ids })
  await assert.rejects(f.call('presented', { ids: Array(26).fill('invalid') }))
})
test('delete requires a read receipt and persists across restarts and catalog refreshes', async (t) => {
  const f = fixture(t)
  const { call } = f
  const { update } = await call('check')
  const notice = 'notice:' + example.items[0].id
  const intro = 'intro:' + f.current
  const task = 'local:zotero:paused'
  for (const id of [notice, intro, task, update.id]) {
    await assert.rejects(call('delete', { id }))
    await call('read', { id })
    assert((await call('delete', { id })).removed.includes(id))
    await assert.rejects(call('delete', { id }))
  }
  f.start()
  const status = await call('check')
  assert.deepEqual(status.items, example.items.slice(1))
  assert(!status.update && status.hasUpdate)
  assert(!f.startup().includes(update.id) && !f.startup().includes(notice))
  await assert.rejects(call('open', { version: update.version }))
  const back = await call('undoDelete', { id: notice })
  assert(back.read.includes(notice))
  assert.deepEqual(back.items, example.items)
  const next = await call('resolved', { id: 'zotero' })
  assert(!next.read.includes(task) && !next.removed.includes(task))
  assert(next.removed.includes(intro))
  f.value = feed('2.0.0')
  await call('check')
  f.start()
  assert(f.startup().includes('release:2.0.0'))
  assert(!f.startup().includes(notice))
})
