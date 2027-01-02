'use strict'
const label = require('./version-label.cjs')
const repo = 'ZEVIN17/PaperViz'
const prefix = 'https://zevin17.github.io/PaperViz/'
const releases = 'https://github.com/' + repo + '/releases'
function requireField(ok, field) {
  if (!ok) throw Error('Invalid catalog field · ' + field)
}
function version(s) {
  requireField(typeof s === 'string' && /^(0|[1-9]\d{0,5})(\.(0|[1-9]\d{0,5})){2}$/.test(s), 'version')
  return s
}
function compare(a, b) {
  const x = version(a).split('.'),
    y = version(b).split('.')
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}
function packageNames(v) {
  return ['mac-arm64.dmg', 'win-x64.exe'].map((s) => 'PaperViz-' + label(version(v)) + '-' + s)
}
function only(obj, keys) {
  requireField(
    obj &&
      typeof obj === 'object' &&
      !Array.isArray(obj) &&
      Object.keys(obj).every((k) => keys.includes(k)),
    keys.join(', '),
  )
}
function text(s, max) {
  requireField(
    typeof s === 'string' &&
      s.trim() === s &&
      s.length > 0 &&
      s.length <= max &&
      !/[<>\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]|:\/\/|www\.|\]\(|\b(?:mailto|javascript|data|file):/i.test(
        s,
      ),
    'plain text',
  )
}
function instant(s) {
  requireField(
    typeof s === 'string' &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(s) &&
      Number.isFinite(Date.parse(s)) &&
      new Date(s).toISOString() === s.replace('Z', '.000Z'),
    'UTC date',
  )
  return Date.parse(s)
}
function highlights(value) {
  only(value, ['zh', 'en'])
  for (const lang of ['zh', 'en']) {
    const lines = value[lang]
    const limit = lang === 'zh' ? 50 : 220
    requireField(Array.isArray(lines) && lines.length >= 1 && lines.length <= 3, '1–3 bullets')
    for (const line of lines) text(line, limit * 2)
    requireField(
      new Set(lines).size === lines.length && [...lines.join('')].length <= limit,
      'short bullets',
    )
  }
  requireField(value.zh.length === value.en.length, 'matching translations')
  return value
}
function releaseGuide(current) {
  const editions = require('./whats-new.cjs')
  for (const [key, content] of Object.entries(editions)) {
    version(key)
    only(content, ['update', 'intro'])
    highlights(content.update)
    highlights(content.intro)
  }
  const edition = editions[version(current)]
  requireField(edition, 'release guide')
  return edition
}
function notices(feed) {
  only(feed, ['schema', 'revision', 'items'])
  requireField(
    feed.schema === 1 && Number.isSafeInteger(feed.revision) && feed.revision > 0,
    'schema/revision',
  )
  requireField(Array.isArray(feed.items) && feed.items.length <= 24, 'items')
  const ids = new Set()
  for (const item of feed.items) {
    only(item, ['id', 'kind', 'from', 'until', 'min', 'max', 'action', 'zh', 'en'])
    requireField(
      typeof item.id === 'string' && /^[a-z][a-z0-9-]{1,47}$/.test(item.id) && !ids.has(item.id),
      'unique id',
    )
    ids.add(item.id)
    requireField(['tip', 'announcement'].includes(item.kind), 'kind')
    requireField(['guide', 'help', 'connections', 'none'].includes(item.action), 'action')
    requireField(instant(item.until) > instant(item.from), 'time window')
    if (item.min !== undefined) version(item.min)
    if (item.max !== undefined) version(item.max)
    if (item.min && item.max) requireField(compare(item.max, item.min) >= 0, 'version range')
    for (const lang of ['zh', 'en']) {
      only(item[lang], ['title', 'body'])
      text(item[lang].title, 80)
      text(item[lang].body, 400)
      requireField(
        [...item[lang].body].length <= (lang === 'zh' ? 50 : 220),
        item.id + ' · ' + lang + ' body',
      )
    }
  }
  requireField(Buffer.byteLength(JSON.stringify(feed)) <= 48000, 'size')
  return feed
}
function catalog(raw) {
  const v = version(raw.version)
  requireField(
    raw.repo === repo &&
      raw.prefix === prefix &&
      Array.isArray(raw.downloads) &&
      raw.downloads.length === 2 &&
      Array.isArray(raw.missing) &&
      !raw.missing.length,
    'public release',
  )
  const downloads = packageNames(v).map((name) => {
    const asset = raw.downloads.find((d) => d?.name === name)
    requireField(
      asset &&
        asset.url === releases + '/download/' + label.tag(v) + '/' + name &&
        typeof asset.hash === 'string' &&
        /^[0-9a-f]{64}$/.test(asset.hash),
      'installer',
    )
    return { name, url: asset.url, hash: asset.hash }
  })
  return {
    version: v,
    repo,
    prefix,
    missing: [],
    downloads,
    ...(raw.highlights !== undefined && { highlights: highlights(raw.highlights) }),
    news: notices(raw.news ?? { schema: 1, revision: 1, items: [] }),
  }
}
function visible(item, current, now) {
  return (
    instant(item.from) <= now &&
    now < instant(item.until) &&
    (!item.min || compare(current, item.min) >= 0) &&
    (!item.max || compare(current, item.max) <= 0)
  )
}
module.exports = {
  repo,
  prefix,
  releases,
  version,
  compare,
  packageNames,
  notices,
  catalog,
  visible,
  highlights,
  releaseGuide,
}
