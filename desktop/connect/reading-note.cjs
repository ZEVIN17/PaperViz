'use strict'
const { splitSelection } = require('../selection-parts.cjs')
const noteLink = require('../note-link.cjs')
const { sliceText } = require('../slice-text.cjs')

const path = require('node:path')
const { encode, hash, safe } = require('./vault.cjs')
const { identifier } = require('./zotero-doi.cjs')
const Turndown = process.versions.electron ? require('../../dist/note-markdown.cjs') : require('turndown')
const line = (v) =>
  String(v || '')
    .replace(/\s+/g, ' ')
    .trim()
const literal = (v) => line(v).replace(/([\\[\]()`*_<>~#|])/g, '\\$1')
const pageOf = (v) => (Number.isSafeInteger(v) && v > 0 ? v : 1)
const isPaper = (v) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v)
const link = (id, page = 1, text = '') =>
  'paperviz://open/' +
  id +
  '?page=' +
  pageOf(page) +
  (text ? '&text=' + encode(sliceText(String(text), 0, 220)) : '')
const folder = 'PaperViz'
const assetFolder = folder + '/Attachments'
const notesFolder = folder + '/Notes'
const nameOf = (paper) =>
  notesFolder +
  (paper.layout === 'topic' && paper.topic
    ? '/Topic - ' +
      safe(paper.topic)
        .replace(/[#^%\[\]]/g, '-')
        .replace(/[. ]+$/, '')
        .toWellFormed() +
      ' · ' +
      hash(paper.topic).slice(0, 6)
    : '') +
  '/' +
  safe(paper.title)
    .replace(/[#^%\[\]]/g, '-')
    .toWellFormed() +
  ' · ' +
  paper.id.slice(0, 12) +
  '.md'
const header = (id) => '---\npaperviz-id: "' + id + '"\npaperviz-source: "' + link(id) + '"\n---\n\n'
const personal = (zh) => (zh ? '## 我的思考' : '## My reflections')
// Keep the snapshot within one SQLite read transaction. Skip cached translations,
// chat transcripts, private drafts, revisions and an entire paper in the trash.
const statements = new WeakMap()
function snapshot(db, id, archived, layout) {
  if (!isPaper(id)) throw new Error('Invalid paper.')
  // The permission preview spans several papers. Its read transaction
  // belongs to the caller, while ordinary writes snapshot one paper.
  const own = !db.isTransaction
  if (own) db.exec('BEGIN')
  try {
    // Reuse compiled SQL, never a past preview or its permission state.
    let queries = statements.get(db)
    if (!queries) statements.set(db, (queries = {}))
    queries.paper ??= db.prepare(
      'SELECT title,author,subtitle,metadata FROM papers WHERE id=? AND deleted=0',
    )
    const row = queries.paper.get(id)
    if (!row) return null
    const meta = JSON.parse(row.metadata)
    if (meta.folder) queries.folders ??= db.prepare("SELECT value FROM settings WHERE key='folders'")
    const folders = meta.folder && queries.folders.get()
    const topic = folders && JSON.parse(folders.value).find((f) => f.id === meta.folder)?.name
    const data = {
      id,
      title: row.title,
      author: row.author,
      subtitle: row.subtitle,
      topic,
      ...(layout && {
        layout,
        guide: !!meta.guide,
        page: Number.isSafeInteger(meta.page) && meta.page > 0 ? meta.page : 0,
      }),
      zotero: meta.zotero || (layout && meta.zoteroCitation) || undefined,
      notes: [],
      marks: [],
    }
    queries.records ??= db.prepare(
      "SELECT kind,id,value FROM records WHERE paper=? AND kind IN ('note','marks') ORDER BY kind,id",
    )
    const records = queries.records.all(id)
    for (const r of records) {
      const value = JSON.parse(r.value)
      if (r.kind === 'note') {
        if (value.deletedAt || (!value.title && !value.html)) continue
        if (value.archived) archived?.add(r.id)
        data.notes.push({
          id: r.id,
          title: value.title,
          archived: !!value.archived,
          html: value.html,
          topic: value.topic,
          createdAt: value.createdAt,
        })
      } else {
        for (const mark of value.items || []) {
          if (!mark?.text && !mark?.comment && !mark?.note) continue
          const { id, page, text, comment, note } = mark
          const row = { id, page: pageOf(page), text, comment, note }
          // A translated highlight is an explicit choice. Never look up or
          // export unmarked paragraphs from the translation cache.
          if (typeof mark.translationKey === 'string' && mark.translationKey) {
            row.translation = {
              source: typeof mark.source === 'string' ? mark.source.trim() : '',
              ocr: mark.ocrActive === true,
            }
          }
          if (!row.translation && Array.isArray(mark.rects)) {
            const pages = new Set(
              mark.rects
                .map((r) => r?.page)
                .filter((p) => Number.isSafeInteger(p) && p > 0 && p !== row.page),
            )
            if (pages.size) {
              row.otherPages = [...pages]
              const parts = splitSelection(mark, [row.page, ...row.otherPages])
              if (parts) row.pageSources = parts
            }
          }
          data.marks.push(row)
        }
      }
    }
    data.notes.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
    data.marks.sort((a, b) => a.page - b.page)
    return data
  } finally {
    if (own) db.exec('COMMIT')
  }
}

function renderer(note, assets, layout) {
  const td = new Turndown({ headingStyle: 'atx', codeBlockStyle: 'fenced' })
  td.remove(['script', 'style', 'iframe', 'object', 'embed'])
  td.addRule('evidence', {
    filter: 'a',
    replacement: (content, node) => {
      const url = node.getAttribute('href') || ''
      const match = url.match(/^paperviz:\/\/open\/([\da-f]{64})\?page=(\d+)(?:&text=([^&]*))?$/)
      if (!match) return content
      let text = ''
      try {
        text = decodeURIComponent(match[3] || '')
      } catch {}
      return '[' + (content || 'p. ' + match[2]) + '](' + link(match[1], +match[2], text) + ')'
    },
  })
  td.addRule('figures', {
    filter: 'img',
    replacement: (_content, node) => {
      const match = /^data:image\/(?:png|jpe?g);base64,([a-zA-Z0-9+/=]+)$/i.exec(
        node.getAttribute('src') || '',
      )
      if (!match) return literal(node.getAttribute('alt'))
      const bytes = Buffer.from(match[1], 'base64')
      const png = bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
      if (!png && bytes.subarray(0, 3).toString('hex') !== 'ffd8ff') throw Error('Invalid image.')
      const asset =
        (layout ? folder + '/Images' : assetFolder) + '/' + hash(bytes) + (png ? '.png' : '.jpg')
      assets.set(asset, bytes)
      const href = path.posix.relative(path.posix.dirname(note), asset)
      return '![' + literal(node.getAttribute('alt') || 'Figure') + '](' + href + ')'
    },
  })
  return td
}

function render(data, note, zh) {
  const t = (a, b) => (zh ? a : b)
  const { id, title, author, subtitle, topic, zotero: z } = data
  const assets = new Map(),
    ids = []
  const td = renderer(note, assets, data.layout)
  const content = [
    '# ' + literal(title),
    ...[author, subtitle, topic].filter(Boolean).map((v) => literal(v)),
  ]
  const links = ['[' + t('阅读原文', 'Open paper') + '](' + link(id) + ')']
  if (data.page) {
    links.push(
      '[' +
        t('上次读到第 ' + data.page + ' 页', 'Resume on p. ' + data.page) +
        '](' +
        link(id, data.page) +
        ')',
    )
  }
  if (z && z.sha256 === id && /^[A-Z0-9]{8}$/.test(z.parent || z.key)) {
    links.push('[Zotero](zotero://select/library/items/' + (z.parent || z.key) + ')')
    const doi = identifier(z.doi)
    if (doi) links.push('[DOI](https://doi.org/' + doi.split('/').map(encode).join('/') + ')')
    if (z.citationKey) links.push('@' + literal(z.citationKey))
  }
  content.push(links.join(' · '))
  if (data.related?.length) {
    content.push('## ' + t('关联论文与便笺', 'Related papers and notes'))
    content.push(
      data.related
        .map(
          (r) =>
            '- [' +
            literal(r.title || r.paper.slice(0, 12)) +
            '](' +
            link(r.paper) +
            ') · [' +
            t('打开共用便笺', 'Open shared note') +
            '](' +
            r.note +
            ')',
        )
        .join('\n'),
    )
  }
  // Keep a personal heading and a reviewed source correction distinct.
  // Do not change older notes or expose unreviewed alternate metadata.
  if (z?.sha256 === id && Array.isArray(z.accepted) && /^[A-Z0-9]{8}$/.test(z.parent || z.key)) {
    const source = []
    if (
      z.accepted.includes('title') &&
      typeof z.title === 'string' &&
      line(z.title) &&
      z.title !== z.key &&
      z.title !== z.parent &&
      line(z.title) !== line(title)
    )
      source.push(t('题名 ', 'Title · ') + literal(z.title))
    if (
      z.accepted.includes('author') &&
      typeof z.author === 'string' &&
      line(z.author) &&
      line(z.author) !== line(author)
    )
      source.push(t('作者 ', 'Author · ') + literal(z.author))
    if (source.length) content.push('Zotero · ' + source.join(' · '))
  }
  // A single plain paragraph needs no HTML parser. Still use Turndown's
  // own Markdown escaping, including its rules for numbered lists.
  // Memoize only short notes for this destination and its own asset map.
  const snippets = new Map()
  function markdown(html) {
    if (snippets.has(html)) return snippets.get(html)
    const match = typeof html === 'string' && /^<p>([\p{L}\p{N} .,:!。？！、，]+)<\/p>$/u.exec(html)
    const text = match ? td.escape(match[1].replace(/ +/g, ' ').trim()) : td.turndown(html).trim()
    if (html.length <= 4096 && snippets.size < 12) snippets.set(html, text)
    return text
  }
  for (const n of data.notes) {
    const body = markdown(n.html || '')
    if (!body && !n.title) continue
    ids.push('note:' + n.id)
    content.push('## ' + literal(n.title || t('阅读便笺', 'Reading notes')))
    const destination = !n.archived && typeof n.html === 'string' && noteLink.link(id, n.id)
    if (destination) content.push('[' + t('打开这份便笺', 'Open this note') + '](' + destination + ')')
    if (n.topic) content.push(t('主题', 'Topic') + ' · ' + literal(n.topic))
    if (body) content.push(body)
  }
  if (data.marks.length) content.push('## ' + t('原文与批注', 'Highlights and annotations'))
  for (const m of data.marks) {
    const { translation, otherPages, pageSources, ...previous } = m
    // Preserve fallback identity for old marks lacking a UUID, so a
    // provenance improvement alone cannot look like a local deletion.
    ids.push('mark:' + (m.id || hash(JSON.stringify(previous))))
    const source = translation ? translation.source : otherPages ? pageSources?.[0] : m.text
    const page = '[p. ' + m.page + '](' + link(id, m.page, source) + ')'
    if (translation) {
      const label = translation.ocr ? t('识别文字', 'OCR text') : t('原文', 'Source')
      const original = source ? '**' + label + '** · ' + literal(source) + ' ' : ''
      content.push(
        '> ' + original + page + '\n>\n> **' + t('译文', 'Translation') + '** · ' + literal(m.text),
      )
    } else {
      const links = (otherPages || []).map(
        (n, i) => '[p. ' + n + '](' + link(id, n, pageSources?.[i + 1]) + ')',
      )
      content.push('> ' + literal(m.text) + ' ' + [page, ...links].join(' '))
    }
    if (m.comment || m.note) content.push(literal(m.comment || m.note))
  }
  const body = content.join('\n\n').replace(/<!--\s*\/?paperviz:/gi, '&lt;!--paperviz:')
  return { body, assets, ids }
}

module.exports = { snapshot, render, nameOf, folder, assetFolder, notesFolder, header, personal, isPaper }
