'use strict'
// Invoked by the installed app only. No agent bridge, model processes,
// background sync, renderer or network request is started during setup.
const fs = require('node:fs')
const path = require('node:path')
const { Store, atomic, hash } = require('./store.cjs')
const { validExisting } = require('./library-location.cjs')
const { ownership } = require('./library-copy.cjs')
const { guide } = require('./guide.cjs')

function flag(argv) {
  const match = argv.find((s) => /^--setup-defaults(?:=[0-9a-f]{32})?$/.test(s))
  if (!match || argv.some((s) => /^paperviz:|\.pdf$/i.test(s))) return null
  return match.split('=')[1] || ''
}

function createLibrary(home, root, language) {
  const temp = fs.mkdtempSync(path.join(home, '.starter-'))
  const owns = ownership(temp)
  let moved = false
  try {
    const store = new Store(temp)
    try {
      const book = guide(store, { lang: language, initial: true })
      if (!book || hash(fs.readFileSync(store.file(book.id))) !== book.id) throw Error('Invalid guide')
      // Absent lang and theme preferences follow the OS on every launch.
      store.set('prefs', { introduced: true, welcomePending: true })
    } finally {
      store.close()
    }
    if (!owns() || !validExisting(temp) || validExisting(root)) throw Error('Library changed')
    fs.renameSync(temp, root)
    moved = true
  } finally {
    if (!moved && owns()) fs.rmSync(temp, { recursive: true, force: true })
  }
}

function notification(models, zh) {
  const name = (route) => {
    const provider = zh
      ? { 'Local model': '本地模型', API: '自备 API' }[route.provider] ||
        route.provider
      : route.provider
    const model =
      !route.model || route.model === 'default' ? (zh ? '默认模型' : 'default model') : route.model
    const levels = {
      none: '无',
      minimal: '最低',
      low: '低',
      medium: '中',
      high: '高',
      xhigh: '超高',
      max: '最高',
      standard: '标准',
      extended: '扩展',
    }
    const effort = route.effort || 'default'
    const strength = zh
      ? (effort === 'default' ? '默认' : Object.hasOwn(levels, effort) ? levels[effort] : effort) + '强度'
      : effort + ' effort'
    return provider + ' ' + model + '（' + strength + '）'
  }
  const line = (label, route) => label + (route ? '服务目前由 ' + name(route) + ' 提供' : '服务尚未配置')
  if (zh)
    return [
      '**PaperViz 已安装完成。**',
      line('翻译', models.translation) +
        '，' +
        line('问答', models.chat) +
        '；PaperViz 支持多种 Agent 接入，您可以在设置 → 模型服务中自由切换。',
      '现在就可以导入论文，体验双语阅读、图表引用、文献问答和跨篇便笺。书桌上的《用户指南》可以帮助您快速上手。',
      '好用还请您点个 Star🌟，我们会继续努力！',
      '祝您阅读愉快，科研有成！',
    ].join('\n\n')
  const service = (label, route) =>
    label +
    (route ? ' uses ' + name(route).replace('（', '(').replace('）', ')') : ' is not configured') +
    '.'
  return [
    '**PaperViz is installed.**',
    service('Translation', models.translation) +
      ' ' +
      service('Chat', models.chat) +
      ' Switch agents in Settings → AI providers.',
    'Import a paper to read in two languages, cite figures, ask questions and take notes across papers. The User Guide on your desk will help you get started.',
    'If PaperViz helps, please give us a star 🌟 on GitHub. We’ll keep improving it.',
    'Happy reading and good luck with your research!',
  ].join('\n\n')
}

async function initialize({ home, locale, version, electron, nonce = '' }) {
  const location = path.join(home, 'location.json')
  const pointer = fs.lstatSync(location, { throwIfNoEntry: false })
  if (pointer && !pointer.isFile()) throw Error('Invalid location')
  const root = pointer ? JSON.parse(fs.readFileSync(location, 'utf8')) : path.join(home, 'Library')
  if (typeof root !== 'string' || !path.isAbsolute(root)) throw Error('Invalid location')
  const existing = validExisting(root)
  if (!existing) {
    if (pointer) throw Error('Library unavailable')
    createLibrary(home, root, locale.toLowerCase().startsWith('zh') ? 'zh' : 'en')
  }
  // Detection is local and optional. Leave authorization records untouched.
  let models = { translation: null, chat: null }
  try {
    models = require('./connect/index.cjs').create({ dir: home, electron, defaultsOnly: true })
  } catch {}
  try {
    await require('./connect/libraries.cjs').discoverLibraries({ electron, dir: home })
  } catch {}
  const result = { ok: true, version, nonce, models, library: existing ? 'preserved' : 'created' }
  result.message = notification(models, locale.toLowerCase().startsWith('zh'))
  atomic(path.join(home, 'default-setup.json'), JSON.stringify(result))
  return result
}
module.exports = { initialize, flag, notification }
