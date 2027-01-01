// A disposable derived index in the library. A fresh source of truth is always
// available in pages. Never wait for index construction in the UI process.
const { DatabaseSync } = require('node:sqlite')
const { Worker, workerData, parentPort } = require('node:worker_threads')
const path = require('node:path')

function prepare(db) {
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='pv_cjk'").get()) return true
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='pv_text'").get()) {
    // Upgrade the early single-index build. Rebuild only the derived data.
    db.exec(`BEGIN IMMEDIATE;
       DROP TRIGGER IF EXISTS pv_postinsert;
       DROP TRIGGER IF EXISTS pv_postdelete;
       DROP TRIGGER IF EXISTS pv_postupdate;
       DROP TABLE pv_map;
       DROP TABLE pv_text;
       COMMIT;`)
  }
  if (!db.prepare('SELECT 1 FROM pages LIMIT 1 OFFSET 499').get()) return false
  db.exec('BEGIN IMMEDIATE')
  try {
    db.exec(`
      CREATE VIRTUAL TABLE pv_text USING fts5(body, tokenize='trigram', content='', contentless_delete=1, detail=none);
      CREATE VIRTUAL TABLE pv_cjk USING fts5(terms, content='', contentless_delete=1, detail=none);
      CREATE TABLE pv_map(id INTEGER PRIMARY KEY, paper TEXT, num INTEGER, ready INTEGER DEFAULT 0, UNIQUE(paper,num));
      CREATE INDEX pv_pending ON pv_map(ready) WHERE ready=0;
      INSERT INTO pv_map(paper,num) SELECT paper,num FROM pages;
      CREATE TRIGGER pv_postinsert AFTER INSERT ON pages BEGIN
        INSERT INTO pv_map(paper,num) VALUES(new.paper,new.num)
        ON CONFLICT(paper,num) DO UPDATE SET ready=0;
      END;
      CREATE TRIGGER pv_postupdate AFTER UPDATE OF body ON pages BEGIN
        UPDATE pv_map SET ready=0 WHERE paper=new.paper AND num=new.num;
      END;
      CREATE TRIGGER pv_postdelete AFTER DELETE ON pages BEGIN
        DELETE FROM pv_text WHERE rowid=(SELECT id FROM pv_map WHERE paper=old.paper AND num=old.num);
        DELETE FROM pv_cjk WHERE rowid=(SELECT id FROM pv_map WHERE paper=old.paper AND num=old.num);
        DELETE FROM pv_map WHERE paper=old.paper AND num=old.num;
      END;
      COMMIT;`)
    return true
  } catch (e) {
    db.exec('ROLLBACK')
    if (!/no such (module|tokenizer)|unrecognized option/.test(e.message)) throw e
    return false
  }
}

// Keep the first slice short. Later slices can combine many short pages
// without making a dense page occupy the writer for a larger batch.
const filling = new WeakSet()
function fill(db) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const rows = []
    let bytes = 0
    const limit = filling.has(db) ? 128 : 16
    const pending = db.prepare(
      'SELECT m.id,p.body FROM pv_map m JOIN pages p USING(paper,num) WHERE m.ready=0 LIMIT ?',
    )
    for (const row of pending.iterate(limit)) {
      rows.push(row)
      bytes += row.body.length * 2
      if (rows.length >= 16 && bytes >= 32 * 1024) break
    }
    const save = db.prepare('INSERT OR REPLACE INTO pv_text(rowid,body) VALUES(?,?)')
    const pairSave = db.prepare('INSERT OR REPLACE INTO pv_cjk(rowid,terms) VALUES(?,?)')
    const remove = db.prepare('DELETE FROM pv_cjk WHERE rowid=?')
    const done = db.prepare('UPDATE pv_map SET ready=1 WHERE id=?')
    for (const r of rows) {
      save.run(r.id, r.body)
      const words = new Set()
      for (const [line] of r.body.matchAll(/[\u3400-\u9fff]{2,}/g))
        for (let i = 1; i < line.length; i++) words.add(line.slice(i - 1, i + 1))
      if (words.size) pairSave.run(r.id, [...words].join(' '))
      else remove.run(r.id)
      done.run(r.id)
    }
    db.exec('COMMIT')
    if (rows.length) filling.add(db)
    else filling.delete(db)
    return rows.length
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}

const { matchingNotes, findNotes, workerNotes } = require('./desk-notes.cjs')
const { fold, locator } = require('./excerpt.cjs')

// Below the FTS threshold use a bounded, read-only view for successive
// paper searches. The first request after a write goes straight to SQLite.
// This worker never writes pages. data_version is read in the same snapshot
// as the rows, so imports, OCR, trash and restores invalidate it together.
function smallLibrary(db) {
  const revision = db.prepare('PRAGMA data_version')
  const notes = db.prepare(matchingNotes(db))
  let version, documents
  return (q) => {
    const current = revision.get().data_version
    if (current !== version) {
      version = current
      documents = undefined
      return null
    }
    if (documents === undefined) {
      const budget = db.prepare(`SELECT count(*) AS n, sum(length(CAST(body AS BLOB))) AS bytes
        FROM (SELECT body FROM pages LIMIT 500)`).get()
      documents = null
      if (budget.n > 0 && budget.n < 500 && budget.bytes <= 1024 * 1024) {
        const rows = db.prepare('SELECT paper,lower(body) AS body,instr(body,char(0)) AS nul FROM pages').all()
        if (rows.every((r) => !r.nul && typeof r.body === 'string')) {
          documents = new Map()
          for (const { paper, body } of rows) {
            if (!documents.has(paper)) documents.set(paper, [])
            documents.get(paper).push(body)
          }
        }
      }
    }
    if (!documents || !q.isWellFormed()) return null
    const ids = new Set(notes.all(q).map((r) => r.paper))
    const phrase = fold(q)
    for (const [paper, pages] of documents)
      if (pages.some((body) => body.includes(phrase))) ids.add(paper)
    return [...ids].sort()
  }
}

function query(db, { q, mode, offset = 0 }, ready, small) {
  if (typeof q !== 'string' || !q || q.includes('\0') || !q.isWellFormed()) return []
  if (small && !ready && mode === 'papers') {
    const result = small(q)
    if (result) return result
  }
  const chars = Array.from(q.slice(0, 96))
  const use = ready && chars.length >= 3 && !/[\uD800-\uDFFF]/u.test(q.slice(0, 96))
  // detail=none uses smaller postings. Intersect literal trigrams, then
  // verify the entire exact phrase, including punctuation, against the PDF.
  const pairs = ready && /^[\u3400-\u9fff]{2}$/.test(q)
  // SQLite lower() changes only ASCII letters. For all other literals,
  // including Han text, compare directly without copying each page.
  const exact = /[A-Za-z]/.test(q) ? 'instr(lower(p.body),lower(?))>0' : 'instr(p.body,?)>0'
  const params = []
  let from = 'pages AS p'
  // Without a trigram or Han pair there is no narrower candidate list.
  // The desk can stop at the first matching page per paper. For passages
  // visit recent pages first so even a one-letter input can stop at 41.
  let dense = ready && !use && !pairs
  if (use || pairs) {
    const pieces = new Set()
    for (let i = 0; i <= chars.length - 3; i += Math.max(1, Math.floor(chars.length / 8)))
      pieces.add(
        '"' +
          chars
            .slice(i, i + 3)
            .join('')
            .replaceAll('"', '""') +
          '"',
      )
    const source = pairs ? 'pv_cjk' : 'pv_text'
    params.push(pairs ? q : [...pieces].join(' AND '))
    // A large posting list can be confined to old papers. For excerpts,
    // inspect a bounded recent prefix before choosing chronological order.
    dense =
      mode === 'papers'
        ? !!db
            .prepare(`SELECT 1 FROM ${source} WHERE ${source} MATCH ? LIMIT 1 OFFSET 2047`)
            .get(params[0])
        : !!db
            .prepare(
              `SELECT 1 FROM (
                SELECT p.body FROM papers AS a INDEXED BY recent CROSS JOIN pages AS p ON p.paper=a.id
                WHERE a.deleted=0 ORDER BY a.updated DESC LIMIT 96
              ) AS p WHERE ${exact} LIMIT 1 OFFSET 40`,
            )
            .get(q)
    from = `(SELECT rowid id FROM ${source} WHERE ${source} MATCH ? UNION SELECT id FROM pv_map WHERE ready=0) AS candidates
      CROSS JOIN pv_map AS m ON m.id=candidates.id CROSS JOIN pages AS p ON p.paper=m.paper AND p.num=m.num`
  }
  params.push(q)
  if (mode === 'papers') {
    const papers = dense
      ? `SELECT id paper FROM papers a WHERE EXISTS(
          SELECT 1 FROM pages p WHERE p.paper=a.id AND ${exact})`
      : `SELECT DISTINCT p.paper FROM ${from} WHERE ${exact}`
    return db
      .prepare(`${papers} UNION ${matchingNotes(db)}`)
      .all(...(dense ? [q] : params), q)
      .map((r) => r.paper)
  }
  // For broad queries visit recent papers first. SQLite can stop after 41
  // matches, still ordering tied timestamps by paper id and page number.
  const passages = dense
    ? 'papers AS a INDEXED BY recent CROSS JOIN pages AS p ON p.paper=a.id'
    : `${from} JOIN papers a ON a.id=p.paper`
  const rows = db
    .prepare(
      `SELECT p.paper,p.num,a.title${mode === 'reading' ? ',a.subtitle' : ''} FROM ${passages}
    WHERE a.deleted=0 AND ${exact} ORDER BY a.updated DESC,a.id,p.num LIMIT 41 OFFSET ?`,
    )
    .all(...(dense ? [q] : params), Math.max(0, offset | 0))
  const fetch = db.prepare('SELECT body,layout FROM pages WHERE paper=? AND num=?')
  const extract = locator(q, mode === 'reading')
  return rows.map(({ paper, num, title, subtitle }) => {
    const { body, layout } = fetch.get(paper, num)
    return { paper, page: num, title, ...(subtitle && { subtitle }), ...extract(body, JSON.parse(layout).blocks) }
  })
}

function service(root) {
  const worker = new Worker(__filename, {
    workerData: { library: path.join(root, 'library.sqlite'), feature: 'passages' },
  })
  let seq = 0,
    dead = false
  const waiting = new Map()
  const fail = (e) => {
    dead = true
    for (const c of waiting.values()) c.reject(e)
    waiting.clear()
  }
  worker.on('message', ({ id, error, data }) => {
    const c = waiting.get(id)
    waiting.delete(id)
    if (c) error ? c.reject(new Error(error)) : c.resolve(data)
  })
  worker.on('error', fail)
  worker.on('exit', () => fail(new Error('Search closed / 检索已关闭')))
  return {
    search: (request) =>
      new Promise((resolve, reject) => {
        if (dead) return reject(new Error('Search unavailable / 检索暂不可用'))
        waiting.set(++seq, { resolve, reject })
        worker.postMessage({ id: seq, request })
      }),
    close: () => worker.terminate(),
  }
}

if (workerData?.feature === 'passages') {
  const db = new DatabaseSync(workerData.library)
  db.exec('PRAGMA busy_timeout=1500')
  const refreshNotes = workerNotes(db)
  let ready = false,
    small = smallLibrary(db),
    timer
  function build() {
    timer = null
    try {
      if (fill(db)) timer = setTimeout(build, 10)
    } catch (e) {
      if (/busy|locked/i.test(e.message)) timer = setTimeout(build, 150)
    }
  }
  function snapshot(request) {
    db.exec('BEGIN')
    try {
      if (request.mode === 'papers' || request.mode === 'deskNotes') refreshNotes()
      if (request.mode === 'deskNotes') return findNotes(db, request)
      try {
        return query(db, request, ready, small)
      } catch (e) {
        if (!ready) throw e
        return query(db, request, false)
      }
    } finally {
      db.exec('ROLLBACK')
    }
  }
  parentPort.on('message', ({ id, request }) => {
    try {
      if (request.mode === 'savedPage' || request.mode === 'exportSaved') {
        const data = require('./saved-entries.cjs')[request.mode](db, request)
        parentPort.postMessage({ id, data })
        return
      }
      if (request.mode === 'stars' || request.mode === 'terms') {
        const data = require('./lens.cjs').stars(db, request.mode === 'terms')
        parentPort.postMessage({ id, data })
        return
      }
      if (request.mode === 'deskNotes') {
        parentPort.postMessage({ id, data: snapshot(request) })
        return
      }
      if (request.mode === 'noteLink') {
        const data = require('./note-link.cjs').find(db, request)
        parentPort.postMessage({ id, data })
        return
      }
      if (request.mode === 'opening') {
        const { paper, kind, preferred } = request
        const data = require('./entries.cjs').opening(db, paper, kind, preferred)
        parentPort.postMessage({ id, data })
        return
      }
      if (request.mode === 'revisit') {
        const data = require('./revisit.cjs').revisit(db, request)
        parentPort.postMessage({ id, data })
        return
      }
      if (request.mode === 'history') {
        const data = require('./entries.cjs').history(db, request)
        parentPort.postMessage({id,data})
        return
      }
      if (!ready)
        try {
          ready = prepare(db)
          if (ready) small = null
        } catch {
          ready = false
        }
      if (ready && !timer && db.prepare('SELECT 1 FROM pv_map WHERE ready=0 LIMIT 1').get())
        timer = setTimeout(build, 50)
      parentPort.postMessage({ id, data: snapshot(request) })
    } catch (e) {
      parentPort.postMessage({ id, error: e.message })
    }
  })
}
module.exports = { query, prepare, fill, service }
