'use strict'
const { notices, catalog, visible, releaseGuide } = require('../desktop/news-format.cjs')
const { releaseCopy, localCopy } = require('../desktop/inbox-copy.cjs')
const { version } = require('../package.json')
const fs = require('node:fs')
const { atomic } = require('../desktop/store.cjs')
const [mode, file = 'site/news.json', at] = process.argv.slice(2)
const guide = releaseGuide(version)
const news = notices(JSON.parse(fs.readFileSync(file, 'utf8')))
const target = 'public/catalog.json'
const old = JSON.parse(fs.readFileSync(target, 'utf8'))
const prior = catalog(old).news
if (
  news.revision < prior.revision ||
  (JSON.stringify(news) !== JSON.stringify(prior) && news.revision === prior.revision)
)
  throw Error('Increase the revision when changing or withdrawing notices.')
const next = { ...old, news }
catalog(next)
const raw = JSON.stringify(next, null, 2) + '\n'
if (Buffer.byteLength(raw) > 65536) throw Error('Catalog too large')
console.log('Revision', news.revision, '·', news.items.length, 'notices ·', old.version, 'published')
if (mode === 'preview') {
  const now = at ? Date.parse(at) : Date.now()
  if (!Number.isFinite(now)) throw Error('Invalid preview date')
  const count = (body) => [...body].length + '/50'
  for (const kind of ['update', 'intro']) {
    console.log(
      '\n' + (kind === 'update' ? '新版本提醒' : '升级后导读'),
      '·',
      count(guide[kind].zh.join('')),
    )
    for (const lang of ['zh', 'en']) {
      const copy = releaseCopy(kind, version, guide[kind], lang)
      console.log(copy.title)
      for (const line of copy.lines) console.log('  • ' + line)
      console.log([copy.action, copy.later].filter(Boolean).join('    '))
    }
  }
  for (const item of news.items) {
    console.log(
      '\n' + (item.kind === 'tip' ? '使用技巧' : '新功能公告'),
      '·',
      count(item.zh.body),
      '·',
      item.id,
      item.action,
      visible(item, version, now) ? 'visible' : 'hidden',
      item.from,
      item.until,
    )
    for (const lang of ['zh', 'en']) console.log(item[lang].title + '\n' + item[lang].body)
  }
  console.log('\n本机事项 · 示例')
  for (const lang of ['zh', 'en']) {
    const copy = localCopy('zotero', 'paused', lang)
    console.log([copy.title, copy.body, copy.action].join('\n'))
  }
} else if (mode === 'stage' && file === 'site/news.json') {
  atomic(target, raw)
  console.log('Staged locally. Review public/catalog.json before publishing.')
} else if (mode !== 'check') throw Error('Use check, preview, or stage with site/news.json')
