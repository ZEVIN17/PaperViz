'use strict'
// No HTML or scripts from another application enter the editor. Only the text
// of explicitly shared reading notes and annotations may leave this book.
const { signature } = require('./zotero-life.cjs')
const { check } = require('./zotero-transfer.cjs')
const { link } = require('../note-link.cjs')
const escape = (s) =>
  String(s || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
function text(html) {
  return String(html || '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>|<\/(?:div|p|h[1-6]|li)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(
      /&(?:nbsp|amp|lt|gt|quot|#39);/g,
      (s) => ({ '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" })[s],
    )
    .trim()
}
function position(mark, layout) {
  const page = mark.page
  const box = layout?.pdfBox
  if (
    !Array.isArray(box) ||
    box.length !== 4 ||
    !box.every(Number.isFinite) ||
    layout.pdfRotation !== 0 ||
    !Number.isSafeInteger(page) ||
    page < 1 ||
    !Array.isArray(mark.rects) ||
    !mark.rects.length ||
    mark.rects.length > 512 ||
    mark.translationKey ||
    mark.ocrActive
  )
    return
  const [x0, y0, x1, y1] = box,
    w = x1 - x0,
    h = y1 - y0
  if (w <= 0 || h <= 0 || w > 100000 || h > 100000) return
  const rects = []
  for (const r of mark.rects) {
    if (
      r.page !== page ||
      ![r.x, r.y, r.w, r.h].every(Number.isFinite) ||
      r.w <= 0 ||
      r.h <= 0 ||
      r.x < 0 ||
      r.y < 0 ||
      r.x + r.w > 1 ||
      r.y + r.h > 1
    )
      return
    rects.push(
      [x0 + r.x * w, y1 - (r.y + r.h) * h, x0 + (r.x + r.w) * w, y1 - r.y * h].map((v) =>
        Number(v.toFixed(3)),
      ),
    )
  }
  return { pageIndex: page - 1, rects }
}
function outgoing(store, p, parent, file) {
  const records = store.db
    .prepare(
      "SELECT id,value,kind FROM records WHERE paper=? AND kind IN ('marks','note') ORDER BY kind,id",
    )
    .all(p.id)
  const output = new Map(),
    origins = new Map()
  const page = store.db.prepare('SELECT layout FROM pages WHERE paper=? AND num=?')
  const prefix = 'PV:' + p.id.slice(0, 16) + ':'
  for (const row of records) {
    const value = JSON.parse(row.value)
    if (value.deletedAt || value.archived || value.externalCopy || value.linkedPapers?.length) continue
    if (row.kind === 'note') {
      const name = prefix + signature('note', row.id).slice(0, 24)
      origins.set(name, { noteId: row.id })
      const body = text(value.html)
      if (!body && !value.title) continue
      const href = link(p.id, row.id) || 'paperviz://open/' + p.id + '?page=1'
      output.set(name, {
        itemType: 'note',
        parentItem: parent.key,
        tags: [{ tag: name }],
        note:
          '<h2>' +
          escape(value.title || 'PaperViz') +
          '</h2><p>' +
          escape(body).replaceAll('\n', '<br/>') +
          '</p><p><a href="' +
          escape(href) +
          '">PaperViz</a></p>',
      })
    } else
      for (const m of value.items || []) {
        if (!m.id || !m.text || m.externalCopy) continue
        const name = prefix + signature('mark', row.id, m.id).slice(0, 24)
        origins.set(name, { markId: m.id, marks: row.id })
        const tags = [{ tag: name }]
        const pos = position(m, JSON.parse(page.get(p.id, m.page)?.layout || 'null'))
        if (!pos) {
          output.set(name, {
            itemType: 'note',
            parentItem: parent.key,
            tags,
            note:
              '<blockquote>' +
              escape(m.text) +
              '</blockquote><p>' +
              escape(m.comment || m.note) +
              '</p><p><a href="paperviz://open/' +
              p.id +
              '?page=' +
              (Number.isSafeInteger(m.page) ? m.page : 1) +
              '">PaperViz</a></p>',
          })
          continue
        }
        const index =
          String(pos.pageIndex).padStart(5, '0') +
          '|000000|' +
          String(Math.max(0, Math.min(99999, Math.round(m.rects[0].y * 9999)))).padStart(5, '0')
        output.set(name, {
          itemType: 'annotation',
          parentItem: file.key,
          tags,
          annotationType: m.underline ? 'underline' : 'highlight',
          annotationText: m.text,
          annotationComment: String(m.comment || m.note || ''),
          annotationPageLabel: String(m.page),
          annotationSortIndex: index,
          annotationColor: /^#[0-9a-f]{6}$/i.test(m.color) ? m.color : '#ffd400',
          annotationPosition: JSON.stringify(pos),
        })
      }
  }
  return { output, origins }
}
function saveCopy(store, p, row) {
  const r = row.data
  const body =
    r.itemType === 'note'
      ? text(r.note)
      : [r.annotationText, r.annotationComment].filter(Boolean).join('\n')
  if (!body || body.length > 100000) return false
  const id = 'zotero-' + row.key + '-' + row.version
  if (!store.db.prepare("SELECT 1 FROM records WHERE paper=? AND kind='note' AND id=?").get(p.id, id)) {
    store.save(p.id, 'note', id, {
      title: 'Zotero · ' + body.split('\n')[0].slice(0, 40),
      html: '<p>' + escape(body).replaceAll('\n', '<br/>') + '</p>',
      createdAt: Date.now(),
      externalCopy: true,
    })
  }
  return true
}
async function synchronize({
  p,
  store,
  parent,
  file,
  items,
  children,
  inspect,
  write,
  issue,
  get,
  save,
  guard,
  changed,
  scope,
}) {
  if (parent.data.itemType === 'attachment') return
  const { output: entries, origins } = outgoing(store, p, parent, file)
  const key = 'writing:' + p.id
  const map = structuredClone(get(key) || {})
  const related = [...(children.get(parent.key) || []), ...(children.get(file.key) || [])].filter(
    (x) => ['note', 'annotation'].includes(x.data.itemType) && !x.data.deleted,
  )
  const prefix = 'PV:' + p.id.slice(0, 16) + ':'
  function remember(id, val) {
    map[id] = val
    save(key, { ...map })
  }
  function upsert(r) {
    const list = children.get(r.data.parentItem) || []
    const next = list.filter((i) => i.key !== r.key)
    if (!r.data.deleted) next.push(r)
    children.set(r.data.parentItem, next)
  }
  for (const [id, data] of entries) {
    const old = map[id],
      body = signature(data)
    const matches = related.filter((r) => r.data.tags?.some((t) => t.tag === id))
    let r = matches[0]
    if (old?.trashed && old.grant === scope.grant && !r && scope.deletions) {
      const previous = await inspect(old.key)
      guard()
      if (
        previous?.data.deleted &&
        previous.version === old.version &&
        previous.data.parentItem === data.parentItem &&
        previous.data.tags?.some((t) => t.tag === id)
      ) {
        r = await write('items', { key: old.key, version: old.version, deleted: 0 })
        upsert(r)
        remember(id, { ...old, version: r.version, trashed: false })
        continue
      }
    }
    if (
      matches.length > 1 ||
      (r && (r.data.itemType !== data.itemType || r.data.parentItem !== data.parentItem)) ||
      (old && (!r || r.key !== old.key))
    ) {
      issue(id, 'writing', p.title)
      continue
    }
    if (r && (!old || old.version !== r.version)) {
      // An interrupted POST can be adopted only if the submitted text matches.
      const equals = Object.entries(data).every(
        ([k, v]) => k === 'tags' || JSON.stringify(v) === JSON.stringify(r.data[k]),
      )
      if (!equals) {
        const choice = issue(
          id,
          'writing',
          p.title,
          text(r.data.note || r.data.annotationText).slice(0, 150),
          ['copy', 'keep'],
          [r.key, r.version, body],
        )
        if (!choice) continue
        if (choice === 'copy') {
          guard()
          if (!saveCopy(store, p, r)) continue
          changed(p.id)
        }
        remember(id, { key: r.key, version: r.version, body, protected: true })
        continue
      }
    }
    if (r && old?.body === body && old.version === r.version) {
      if (old.grant !== scope.grant && !old.protected) remember(id, { ...old, grant: scope.grant })
      continue
    }
    if (r && old?.protected) {
      issue(id, 'writing', p.title)
      continue
    }
    if (JSON.stringify(data).length > 250000) {
      issue(id, 'writing', p.title)
      continue
    }
    guard()
    let result = r
    if (
      !r ||
      Object.entries(data).some(([k, v]) => k !== 'tags' && JSON.stringify(v) !== JSON.stringify(r.data[k]))
    ) {
      const payload = r ? { ...data, key: r.key, version: r.version, tags: r.data.tags } : data
      result = await write('items', payload)
      check(result.data.parentItem === data.parentItem && result.data.tags?.some((t) => t.tag === id))
      upsert(result)
    }
    remember(id, { key: result.key, version: result.version, body, grant: scope.grant, ...origins.get(id) })
  }
  // A foreign note is never edited in place. Only import it with an explicit
  // decision, even when PaperViz already manages the matching parent.
  for (const row of related) {
    if (
      row.data.tags?.some((t) => t.tag?.startsWith('PV:')) ||
      Object.values(map).some((item) => item.key === row.key)
    )
      continue
    if (get('reviewed:' + p.id + row.key) === row.version) continue
    const body =
      row.data.itemType === 'note'
        ? text(row.data.note)
        : String(row.data.annotationText || row.data.annotationComment || '')
    if (!body) continue
    const decision = issue(
      'child:' + row.key,
      'externalNote',
      p.title,
      body.slice(0, 120),
      ['copy', 'skip'],
      [row.version, p.id],
    )
    if (!decision) continue
    guard()
    if (decision === 'copy') {
      if (!saveCopy(store, p, row)) continue
      changed(p.id)
    }
    save('reviewed:' + p.id + row.key, row.version)
  }
  for (const [id, old] of Object.entries(map)) {
    if (entries.has(id) || !scope.deletions || old.grant !== scope.grant || old.protected || old.trashed)
      continue
    const r = items.get(old.key)
    if (
      !r ||
      r.version !== old.version ||
      !related.includes(r) ||
      !r.data.tags?.some((t) => t.tag === id)
    ) {
      issue(id, 'writing', p.title)
      continue
    }
    // Moving a note to an archive or losing page geometry is not a delete signal.
    const deleted = store.db
      .prepare("SELECT id,kind,value FROM records WHERE paper=? AND kind IN ('note','marks')")
      .all(p.id)
      .some((s) =>
        s.kind === 'note'
          ? prefix + signature('note', s.id).slice(0, 24) === id && JSON.parse(s.value).deletedAt
          : old.markId &&
            old.marks === s.id &&
            !(JSON.parse(s.value).items || []).some((m) => m.id === old.markId),
      )
    if (!deleted) continue
    guard()
    const result = await write('items', { key: r.key, version: r.version, deleted: 1 })
    upsert(result)
    remember(id, { ...old, trashed: true, version: result.version })
  }
}
module.exports = { synchronize, position, text, escape }
