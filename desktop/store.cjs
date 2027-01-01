const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto')
const composer = require('./composer.cjs')
const removal = require('./removal.cjs')
const ocrIndex = require('./ocr-index.cjs')
const validId = require('./record-id.cjs')
const { DatabaseSync } = require('node:sqlite')
const fileIdentity = (file) => {
  const stat = fs.statSync(file, { bigint: true })
  return [stat.dev, stat.ino, stat.birthtimeNs].join('/')
}
const hash = (b) => crypto.createHash('sha256').update(b).digest('hex')
const check = (x, message = 'Invalid data / 数据无效') => {
  if (!x) throw Error(message)
}
const json = JSON.stringify,
  parse = JSON.parse
const incomplete = '.paperviz-incomplete'
const tables = ['papers', 'settings', 'pages', 'records', 'drafts']
const modified = 'Missing or modified PDF / 缺失或损坏的原件'
function originalVersion(s, open = false) {
  check(s.isFile() && s.nlink === 1n, modified)
  // Windows can defer timestamps until the last writer has closed.
  const fields = [s.dev, s.ino, s.birthtimeNs, s.size]
  if (!open) fields.push(s.mtimeNs, s.ctimeNs)
  return fields.join('/')
}
function atomic(file, bytes) {
  const stage = file + '.' + crypto.randomUUID() + '.tmp'
  try {
    fs.writeFileSync(stage, bytes, { flag: 'wx', mode: 0o600, flush: true })
    fs.renameSync(stage, file)
  } finally {
    fs.rmSync(stage, { force: true })
  }
}
class Store {
  #creatingCopy
  constructor(root, { creatingCopy = false } = {}) {
    check(
      creatingCopy || !fs.lstatSync(path.join(root, incomplete), { throwIfNoEntry: false }),
      '副本尚未完成，请选择完整书库 · Incomplete library copy',
    )
    this.#creatingCopy = creatingCopy
    this.root = root
    this.dir = path.join(root, 'originals')
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 })
    for (const file of [this.dir, path.join(root, 'library.sqlite')])
      check(
        !fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink(),
        'Unexpected link / 书库路径不允许使用符号链接',
      )
    this.db = new DatabaseSync(path.join(root, 'library.sqlite'))
    try {
      this.databaseIdentity = fileIdentity(path.join(root, 'library.sqlite'))
      this.db.exec('PRAGMA busy_timeout=5000')
      const version = this.db.prepare('PRAGMA user_version').get().user_version
      check(version <= 1, 'Newer library / 需要新版 PaperViz')
      // Install indexes and tables atomically. An existing library with its
      // current schema does not need a write or a new WAL entry on reopen.
      this.db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; BEGIN;
 CREATE TABLE IF NOT EXISTS papers(id TEXT PRIMARY KEY,title TEXT,author TEXT,subtitle TEXT,deleted INTEGER,metadata TEXT,updated INTEGER);
 CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT);
 CREATE TABLE IF NOT EXISTS pages(paper TEXT REFERENCES papers ON DELETE CASCADE,num INTEGER,body TEXT,layout TEXT,PRIMARY KEY(paper,num));
 CREATE TABLE IF NOT EXISTS records(paper TEXT REFERENCES papers ON DELETE CASCADE,kind TEXT,id TEXT,value TEXT,updated INTEGER,PRIMARY KEY(paper,kind,id));
 CREATE TABLE IF NOT EXISTS drafts(id TEXT PRIMARY KEY,paper TEXT REFERENCES papers ON DELETE CASCADE,body TEXT,created INTEGER);
 CREATE INDEX IF NOT EXISTS record_window ON records(paper,kind,updated) WHERE kind IN ('note','chat');
 CREATE INDEX IF NOT EXISTS linked_note ON records(kind) WHERE kind='note' AND (CASE WHEN json_valid(value) THEN json_type(value,'$.linkedPapers') IS NOT NULL ELSE 1 END);
 CREATE INDEX IF NOT EXISTS recent ON papers(updated DESC);
 ${version === 1 ? '' : 'PRAGMA user_version=1;'}
 COMMIT;`)
      this.keyRepair = require('./repair-keys.cjs')(this)
      this.pendingRemovals = removal.recover(this)
      composer.compact(this)
    } catch (error) {
      this.db.close()
      throw error
    }
  }
  tx(fn) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      let r = fn()
      this.db.exec('COMMIT')
      return r
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  get(k) {
    const v = (this.getSetting ??= this.db.prepare('SELECT value FROM settings WHERE key=?')).get(k)
    return v && parse(v.value)
  }
  set(k, v) {
    this.db.prepare('INSERT OR REPLACE INTO settings VALUES (?,?)').run(k, json(v))
  }
  file(id) {
    check(typeof id === 'string' && /^[a-f0-9]{64}$/.test(id))
    const f = path.join(this.dir, id + '.pdf')
    check(
      !fs.lstatSync(this.dir).isSymbolicLink() &&
        !fs.lstatSync(f, { throwIfNoEntry: false })?.isSymbolicLink(),
      'Unexpected link / 书库原件不能是符号链接',
    )
    return f
  }
  read(id) {
    const b = fs.readFileSync(this.file(id))
    check(hash(b) === id, 'PDF changed / 文件指纹不符，请重新关联')
    return b
  }
  item(id) {
    const row = (this.getPaper ??= this.db.prepare('SELECT * FROM papers WHERE id=?')).get(id)
    return row && { ...row, metadata: parse(row.metadata) }
  }
  importPDF(bytes, name, meta = {}) {
    const b = Buffer.from(bytes)
    check(b.subarray(0, 1024).includes('%PDF-'), 'Not a PDF / PDF 文件头无效')
    return this.#mergeOriginal(b, hash(b), name, meta)
  }
  #mergeOriginal(b, id, name, meta) {
    const found = this.item(id)
    const created = !fs.existsSync(this.file(id))
    if (created || hash(fs.readFileSync(this.file(id))) !== id) atomic(this.file(id), b)
    return this.recordImport(id, name, meta, found, created)
  }
  // Place the durable flush on the OS I/O queue while the renderer worker
  // parses this same book. Commit metadata only after successful rename.
  async importQueued(bytes, name, meta = {}) {
    const b = Buffer.from(bytes)
    check(b.subarray(0, 1024).includes('%PDF-'), 'Not a PDF / PDF 文件头无效')
    const id = hash(b),
      file = this.file(id)
    if (fs.existsSync(file)) return this.#mergeOriginal(b, id, name, meta)
    const stage = file + '.' + crypto.randomUUID() + '.tmp'
    const fd = fs.openSync(stage, 'wx', 0o600)
    try {
      try {
        fs.writeFileSync(fd, b)
        await new Promise((resolve, reject) => fs.fsync(fd, (e) => (e ? reject(e) : resolve())))
      } finally {
        fs.closeSync(fd)
      }
      check(this.file(id) === file)
      const found = this.item(id)
      if (found && fs.existsSync(file)) return this.#mergeOriginal(b, id, name, meta)
      fs.renameSync(stage, file)
      return this.recordImport(id, name, meta, found, true)
    } finally {
      fs.rmSync(stage, { force: true })
    }
  }
  recordImport(id, name, meta, found, created) {
    if (found) {
      if (meta.zotero) this.patch(id, { metadata: { zotero: meta.zotero } })
      return { ...this.item(id), duplicate: true }
    }
    const folders = meta.folder && this.get('folders')
    if (Array.isArray(folders) && !folders.some((f) => f.id === meta.folder))
      meta = { ...meta, folder: null }
    if (Object.hasOwn(meta, 'practice')) {
      const { practice, ...props } = meta
      meta =
        practice && id === require('./guide.cjs').practiceId
          ? { ...props, sample: true, title: 'The Reading Gap', author: 'PaperViz Studio' }
          : props
    }
    try {
      this.db
        .prepare('INSERT INTO papers VALUES (?,?,?,?,0,?,?)')
        .run(
          id,
          meta.title || path.basename(name).replace(/\.pdf$/i, ''),
          meta.author || '',
          '',
          json(meta),
          Date.now(),
        )
    } catch (e) {
      if (created) fs.rmSync(this.file(id), { force: true })
      throw e
    }
    return this.item(id)
  }
  patch(id, p, automatic = false) {
    const a = this.item(id)
    return this.#applyPatch(id, p, automatic, a)
  }
  #applyPatch(id, p, automatic, a) {
    check(a)
    // An automatic metadata request may have been queued before a manual edit.
    if (automatic && a.metadata.manual) {
      const { title, author, ...other } = p
      if (!Object.keys(other).length) return
      p = other
    }
    this.updatePaper ??= this.db.prepare(
      'UPDATE papers SET title=?,author=?,subtitle=?,deleted=?,metadata=?,updated=? WHERE id=?',
    )
    this.updatePaper.run(
      p.title ?? a.title,
      p.author ?? a.author,
      p.subtitle ?? a.subtitle,
      p.deleted ?? a.deleted,
      json({ ...a.metadata, ...p.metadata }),
      Date.now(),
      id,
    )
  }
  list(q = '', matches) {
    this.bibliography ??= require('./bibliography.cjs')(this.db)
    return {
      papers: this.bibliography(q, matches),
      folders: this.get('folders') || [],
      prefs: this.get('prefs') || {},
      pin: this.get('pin'),
    }
  }
  removeFolder(folder) {
    this.tx(() => {
      const { papers, folders } = this.list()
      for (const p of papers)
        if (p.metadata.folder === folder) this.#applyPatch(p.id, { metadata: { folder: null } }, false, p)
      this.set(
        'folders',
        folders.filter((f) => f.id !== folder),
      )
    })
  }
  candidates(folder) {
    check(validId(folder))
    return this.db
      .prepare(
        `SELECT id,title,author,subtitle,
      NULLIF(json_extract(metadata,'$.folder'),'') AS folder FROM papers
      WHERE deleted=0 AND json_extract(metadata,'$.folder') IS NOT ?
      ORDER BY updated DESC`,
      )
      .all(folder)
  }
  organize(ids, action, folder, origins) {
    if (origins)
      check(Array.isArray(origins) && origins.length === ids.length && new Set(ids).size === ids.length)
    check(Array.isArray(ids) && ids.length && ['move', 'trash', 'restore'].includes(action))
    return this.tx(() => {
      if (action === 'move' && folder)
        check(
          (this.get('folders') || []).some((f) => f.id === folder),
          'Collection unavailable / 课题夹不存在',
        )
      let index = 0
      for (const id of new Set(ids)) {
        const item = this.item(id)
        check(item && Boolean(item.deleted) === (action === 'restore'), 'Library changed / 书库已改变')
        if (origins)
          check(
            (item.metadata.folder || null) === origins[index++],
            'A paper changed collections. Reload before moving. / 论文所属课题已变动，请重新载入。',
          )
        this.#applyPatch(
          id,
          action === 'move'
            ? { metadata: { folder: folder || null } }
            : { deleted: action === 'trash' ? Date.now() : 0 },
          false,
          item,
        )
      }
    })
  }
  purge(id, choice) {
    return removal.purge(this, Array.isArray(id) ? id : [id], choice)
  }
  indexBatch(id, items, missingOnly = false) {
    check(Array.isArray(items) && items.length <= 128)
    const mode = missingOnly ? 'IGNORE' : 'REPLACE'
    const prefix = 'INSERT OR ' + mode + ' INTO pages VALUES '
    // The reader normally sends twelve pages. Bind those in one SQLite call.
    // Keep large pages and tail rows out of the two cached statements.
    return this.tx(() => {
      const args = []
      let length = 0,
        single
      const flush = () => {
        if (args.length === 12 * 4 && length <= 128 * 1024) {
          this.pageBatches ??= {}
          this.pageBatches[mode] ??= this.db.prepare(prefix + Array(12).fill('(?,?,?,?)').join(','))
          this.pageBatches[mode].run(...args)
        } else if (args.length) {
          single ??= this.db.prepare(prefix + '(?,?,?,?)')
          for (let i = 0; i < args.length; i += 4) single.run(id, args[i + 1], args[i + 2], args[i + 3])
        }
        length = args.length = 0
      }
      for (const { num, body, ...layout } of items) {
        check(Number.isInteger(num) && num > 0 && typeof body === 'string' && Array.isArray(layout.blocks))
        const data = json(layout)
        args.push(id, num, body, data)
        length += body.length + data.length
        if (args.length === 12 * 4 || length > 128 * 1024) flush()
      }
      flush()
    })
  }
  index(id, num, data) {
    check(Number.isInteger(num) && num > 0)
    const { body, ...layout } = data
    this.db.prepare('INSERT OR REPLACE INTO pages VALUES (?,?,?,?)').run(id, num, body, json(layout))
  }
  pages(id) {
    if (!this.getPages) {
      this.getPages = this.db.prepare('SELECT num,body,layout FROM pages WHERE paper=? ORDER BY num')
      this.getPages.setReturnArrays(true)
    }
    return this.getPages.all(id).map(([num, body, layout]) => {
      const data = parse(layout)
      return data.ocrAlternate ? ocrIndex.view(num, body, data) : { ...data, num, body }
    })
  }
  save(paper, kind, id, value) {
    check(['note', 'marks', 'chat', 'tr', 'pins', 'history', 'legacy', 'revision'].includes(kind))
    check(validId.record(kind, id), 'Invalid record id / 无效记录编号')
    const table = this.db
    if (value == null) {
      table.prepare('DELETE FROM records WHERE paper=? AND kind=? AND id=?').run(paper, kind, id)
      return
    }
    this.saveRecord ??= table.prepare('INSERT OR REPLACE INTO records VALUES(?,?,?,?,?)')
    this.saveRecord.run(paper, kind, id, json(value), Date.now())
  }
  records(paper, reader = false) {
    let records = {
      drafts: (this.getDrafts ??= this.db.prepare(
        'SELECT * FROM drafts WHERE paper=? ORDER BY created DESC',
      )).all(paper),
    }
    const filter =
      ' AND NOT (' + composer.pending + ')' + (reader ? " AND kind NOT IN ('note','chat','revision')" : '')
    for (let r of this.db
      .prepare('SELECT rowid,* FROM records WHERE paper=?' + filter + ' ORDER BY updated DESC, rowid DESC')
      .all(paper))
      (records[r.kind] ??= []).push({ ...composer.merge(this.db, r, parse(r.value)), id: r.id })
    return records
  }
  jsonBackup() {
    // Base64 alone can exceed V8's hard string limit. Fail before loading
    // any original. Skip the column scan for small databases.
    const limit = require('node:buffer').constants.MAX_STRING_LENGTH
    const tooLarge =
      '请在「大书库备份」中保存独立副本 · This library is too large for JSON. Use Save a separate copy.'
    let size = 0
    for (const { id } of this.db.prepare('SELECT id FROM papers').iterate()) {
      size += 4 * Math.ceil(fs.statSync(this.file(id)).size / 3)
      if (size > limit) throw Error(tooLarge)
    }
    const bytes =
      this.db.prepare('PRAGMA page_size').get().page_size *
      this.db.prepare('PRAGMA page_count').get().page_count
    if (size + bytes > limit) {
      // SQLite length(TEXT) counts code points, a lower bound on UTF-16
      // output. JSON escaping/metadata may still make the result larger.
      composer.compact(this)
      for (const query of [
        'SELECT sum(length(value)) AS n FROM records',
        'SELECT sum(length(body)+length(layout)) AS n FROM pages',
        'SELECT sum(length(body)) AS n FROM drafts',
        'SELECT sum(length(metadata)) AS n FROM papers',
      ]) {
        size += this.db.prepare(query).get().n ?? 0
        if (size > limit) throw Error(tooLarge)
      }
    }
    try {
      const { rows, originals } = this.backup()
      // Every value comes directly from verified bytes encoded as base64.
      // Encode arbitrary ids and rows with JSON.stringify, including Unicode.
      const parts = Object.keys(originals).map((id) => JSON.stringify(id) + ':"' + originals[id] + '"')
      return (
        '{"format":"paperviz/1","rows":' + JSON.stringify(rows) + ',"originals":{' + parts.join(',') + '}}'
      )
    } catch (e) {
      if (e.code === 'ERR_STRING_TOO_LONG' || (e instanceof RangeError && /string length/i.test(e.message)))
        throw Error(tooLarge)
      throw e
    }
  }
  backup() {
    composer.compact(this)
    const rows = Object.fromEntries(tables.map((t) => [t, this.db.prepare('SELECT * FROM ' + t).all()]))
    rows.settings = rows.settings.filter((r) => r.key !== 'selection')
    const originals = Object.fromEntries(rows.papers.map((p) => [p.id, this.read(p.id).toString('base64')]))
    return { format: 'paperviz/1', rows, originals }
  }
  restoreReport(pack) {
    const report = { skipped: 0, combined: 0 }
    report.imported = this.restore(pack, report)
    return report
  }
  restore(pack, summary) {
    if (pack.format === 'paperviz-web/1') return require('./legacy.cjs')(this, pack, summary)
    return this.#restore(pack, summary)
  }
  // Only an unpublished, empty native library may stage originals before
  // starting the synchronous SQLite transaction. Never accept a receipt
  // from the backup itself, an IPC argument, or an earlier restore.
  async restoreSeparate(pack, guard) {
    check(this.#creatingCopy && fs.lstatSync(path.join(this.root, incomplete)).isFile())
    check(pack.format === 'paperviz/1' && pack.rows && pack.originals)
    const initialVersion = this.db.prepare('PRAGMA data_version').get().data_version
    check(
      tables.every(
        (t) => Array.isArray(pack.rows[t]) && !this.db.prepare('SELECT 1 FROM ' + t + ' LIMIT 1').get(),
      ),
    )
    check(!fs.readdirSync(this.dir).length)
    const papers = pack.rows.papers
    const staged = new Map()
    const flush = (fd) => new Promise((resolve, reject) => fs.fsync(fd, (e) => (e ? reject(e) : resolve())))
    let i = 0,
      width = 4
    while (i < papers.length) {
      guard()
      const batch = []
      let failure
      try {
        while (i < papers.length && batch.length < width) {
          const { id } = papers[i]
          const source = pack.originals[id]
          check(typeof source === 'string' && !staged.has(id), modified)
          const file = this.file(id)
          let fd
          try {
            fd = fs.openSync(file, 'wx', 0o600)
          } catch (error) {
            if (!batch.length || !['EMFILE', 'ENFILE'].includes(error.code)) throw error
            // Drain these handles, then retry this untouched file alone.
            width = 1
            break
          }
          batch.push(fd)
          const bytes = Buffer.from(source, 'base64')
          check(hash(bytes) === id && bytes.subarray(0, 1024).includes('%PDF-'), modified)
          fs.writeFileSync(fd, bytes)
          staged.set(id, { source, identity: originalVersion(fs.fstatSync(fd, { bigint: true }), true) })
          i++
        }
        const results = await Promise.allSettled(batch.map(flush))
        failure = results.find((r) => r.status === 'rejected')?.reason
      } finally {
        for (const fd of batch) {
          try {
            fs.closeSync(fd)
          } catch (e) {
            failure ??= e
          }
        }
      }
      if (failure) throw failure
    }
    guard()
    const report = { skipped: 0, combined: 0 }
    report.imported = this.#restore(pack, report, staged, initialVersion)
    check(fs.readdirSync(this.dir).length === staged.size, modified)
    for (const [id, entry] of staged)
      check(originalVersion(fs.lstatSync(this.file(id), { bigint: true })) === entry.version, modified)
    return report
  }
  #restore(pack, summary, staged, initialVersion) {
    check(pack.format === 'paperviz/1' && pack.rows && pack.originals)
    let made = []
    try {
      return this.tx(() => {
        // After BEGIN IMMEDIATE, no other connection can change the staged
        // library between this check and the end of the restore transaction.
        if (staged)
          check(
            this.db.prepare('PRAGMA data_version').get().data_version === initialVersion,
            'Recovery library changed / 恢复期间临时书库已被修改',
          )
        const { rows, originals } = pack
        check(tables.every((t) => Array.isArray(rows[t])))
        const supplied = new Set(rows.papers.map((r) => r.id))
        check(supplied.size === rows.papers.length, 'Duplicate paper identity / 备份论文标识重复')
        const local = this.list()
        if (staged) check(!local.papers.length && supplied.size === staged.size, modified)
        require('./guide.cjs').restoreStarter(this, rows, local)
        const exist = new Set(local.papers.map((p) => p.id))
        for (let r of rows.papers) {
          if (staged) {
            const entry = staged.get(r.id)
            check(entry && entry.source === originals[r.id], modified)
            const stat = fs.lstatSync(this.file(r.id), { bigint: true })
            check(originalVersion(stat, true) === entry.identity, modified)
            entry.version = originalVersion(stat)
            // Decode once. Independently verify the complete file on disk.
            this.read(r.id)
            continue
          }
          let b = Buffer.from(originals[r.id] || '', 'base64')
          check(hash(b) === r.id && b.subarray(0, 1024).includes('%PDF-'), modified)
          if (!fs.existsSync(this.file(r.id))) {
            atomic(this.file(r.id), b)
            made.push(r.id)
          } else this.read(r.id)
        }
        const draftIds = new Map()
        const seenDrafts = new Set()
        const hasDraft = this.db.prepare('SELECT 1 FROM drafts WHERE id=?')
        const prefix = require('./connect/agent-drafts.cjs').prefix
        for (const d of rows.drafts) {
          if (exist.has(d.paper)) continue
          check(validId(d.id) && !seenDrafts.has(d.id), 'Invalid draft id')
          seenDrafts.add(d.id)
          if (hasDraft.get(d.id)) draftIds.set(d.id, crypto.randomUUID())
        }
        for (let t of tables) {
          const keys = this.db
            .prepare('PRAGMA table_info(' + t + ')')
            .all()
            .map((c) => c.name)
          const stmt = this.db.prepare(
            (['settings', 'papers'].includes(t) ? 'INSERT OR IGNORE INTO ' : 'INSERT INTO ') +
              t +
              ' VALUES(' +
              keys.map(() => '?').join() +
              ')',
          )
          check(Array.isArray(rows[t]))
          let reviewFlags
          for (let r of rows[t]) {
            if (t === 'drafts' && draftIds.has(r.id)) r = { ...r, id: draftIds.get(r.id) }
            if (
              t === 'records' &&
              r.kind === 'history' &&
              typeof r.id === 'string' &&
              r.id.startsWith(prefix)
            ) {
              const mapped = draftIds.get(r.id.slice(prefix.length))
              if (mapped) r = { ...r, id: prefix + mapped }
            }
            if (t === 'papers')
              check(
                typeof r.title === 'string' &&
                  r.title.length > 0 &&
                  parse(r.metadata)?.constructor === Object,
              )
            if (t === 'records')
              check(
                !(r.kind === 'history' && String(r.id).startsWith(composer.prefix)) &&
                  ['note', 'marks', 'chat', 'tr', 'pins', 'history', 'legacy', 'revision'].includes(
                    r.kind,
                  ) &&
                  validId.record(r.kind, r.id),
              )
            if (t === 'pages')
              check(
                Number.isInteger(r.num) &&
                  r.num > 0 &&
                  typeof r.body === 'string' &&
                  Array.isArray(parse(r.layout)?.blocks),
              )
            if (['pages', 'drafts', 'records'].includes(t))
              check(supplied.has(r.paper) && Object.hasOwn(originals, r.paper))
            if (t === 'settings' && r.key === 'folders') {
              const folders = this.get('folders') || []
              const incoming = parse(r.value)
              check(Array.isArray(incoming))
              // Preserve local names and order. The first new occurrence wins.
              const seen = new Set(folders.map((f) => f.id))
              for (const f of incoming) {
                check(typeof f.name === 'string' && typeof f.id === 'string')
                if (!seen.has(f.id)) {
                  folders.push(f)
                  seen.add(f.id)
                }
              }
              this.set('folders', folders)
              continue
            }
            if (t === 'settings' && !['prefs', 'folders', 'pin', 'starter'].includes(r.key)) {
              // Only a true warning for a newly restored, linked PDF. Never
              // transfer a connection grant or affect papers already here.
              if (
                typeof r.key !== 'string' ||
                !/^zotero-recheck-[a-f0-9]{64}$/.test(r.key) ||
                r.value !== 'true'
              )
                continue
              reviewFlags ??= require('./connect/zotero-links.cjs').restorable(rows.papers, exist)
              if (!reviewFlags.has(r.key)) continue
            }
            if (r.paper && exist.has(r.paper)) continue
            // Paper metadata and page layouts were already decoded above.
            if (t === 'records' || t === 'settings') parse(r.value)
            try {
              stmt.run(...keys.map((k) => r[k]))
            } catch (e) {
              if (String(e.message).includes('UNIQUE constraint failed'))
                throw Error(
                  'Duplicate identifiers in backup. Nothing imported. / 备份标识重复，未导入任何内容。',
                )
              throw e
            }
          }
        }
        const imported = rows.papers.filter((r) => !exist.has(r.id)).length
        if (summary) summary.skipped = rows.papers.length - imported
        return imported
      })
    } catch (e) {
      made.forEach((id) => fs.rmSync(this.file(id), { force: true }))
      throw e
    }
  }
  close() {
    // If a full disk prevents folding, the committed journal remains intact.
    try {
      composer.compact(this)
    } catch {}
    this.db.close()
  }
}
module.exports = { Store, atomic, hash, fileIdentity, incomplete }
