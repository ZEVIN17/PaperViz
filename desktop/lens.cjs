const { spawn } = require('node:child_process')
const speechPattern = /^[\p{L}\p{M}0-9]+(?:['’\- .][\p{L}\p{M}0-9]+)*$/u
let voice
function stopVoice() {
  if (voice) {
    voice.kill()
    voice = null
  }
}
async function speak(word) {
  if (
    process.platform !== 'darwin' ||
    typeof word !== 'string' ||
    word.length > 96 ||
    !speechPattern.test(word)
  )
    return false
  stopVoice()
  // Only a short lexical item enters stdin. No shell or application-wide speech settings.
  return new Promise((resolve) => {
    const child = spawn('/usr/bin/say', ['-v', 'Samantha'], {
      stdio: ['pipe', 'ignore', 'ignore'],
      timeout: 14000,
    })
    voice = child
    const finish = (ok) => {
      if (voice === child) voice = null
      resolve(ok)
    }
    child.once('error', () => finish(false))
    child.once('close', (code) => finish(!code))
    child.stdin.on('error', () => {})
    child.stdin.end(word + '\n')
  })
}
// Older standalone Node builds may not have jsonb_each. Keep the same
// query and recover decoded fields with json_extract on either engine.
const tableByDb = new WeakMap()
function itemTable(db) {
  if (!tableByDb.has(db)) {
    // Built-ins can be registered lazily, so probing the module list
    // before the first use produces false negatives on Electron.
    try {
      db.prepare("SELECT 1 FROM jsonb_each('[]')")
      tableByDb.set(db, 'jsonb_each')
    } catch {
      tableByDb.set(db, 'json_each')
    }
  }
  return tableByDb.get(db)
}
// Read only starred entries, never notes, private selections or records in Trash.
function* iterate(db, terms, limited) {
  // For glossary suggestions only return the term, short definition and attribution.
  // Keep context, generated explanations and page coordinates out of both IPC hops.
  const projection = terms
    ? `substr(json_extract(item.value,'$.text'),1,66) AS text,
       substr(json_extract(item.value,'$.answer'),1,161) AS answer,
       json_extract(item.value,'$.time') AS time`
    : `json_extract(item.value,'$.text') AS text,
       json_extract(item.value,'$.answer') AS answer,
       json_extract(item.value,'$.explanation') AS explanation,
       json_extract(item.value,'$.from') AS origin,
       json_extract(item.value,'$.found') AS found,
       json_extract(item.value,'$.time') AS time,
       json_extract(item.value,'$.y') AS y, json_extract(item.value,'$.source') AS source`
  const statement = db.prepare(
    `SELECT r.paper,p.title,item.key AS ordinal,json_extract(item.value,'$.id') AS id,
     json_extract(item.value,'$.page') AS page, ${projection}
     FROM records r JOIN papers p ON p.id=r.paper,
     ${itemTable(db)}(CASE WHEN json_valid(r.value) THEN r.value ELSE '{}' END,'$.entries') item
     WHERE p.deleted=0 AND r.kind='history' AND r.id='lens-v1' AND item.type='object'
     AND json_extract(item.value,'$.star')=1
     ORDER BY time DESC, r.paper, item.key ${limited ? 'LIMIT 500' : ''}`,
  )
  for (const r of statement.iterate()) {
    if (typeof r.text !== 'string' || !Number.isSafeInteger(r.page) || r.page <= 0) continue
    if (terms) {
      if (r.text.length <= 65)
        yield {
          title: String(r.title || '').slice(0, 240),
          page: r.page,
          text: r.text,
          answer: typeof r.answer === 'string' ? r.answer.split(/[\r\n]/u, 1)[0] : '',
        }
      continue
    }
    if (typeof r.answer !== 'string' && typeof r.explanation !== 'string') continue
    yield {
      paper: r.paper,
      title: r.title,
      ordinal: r.ordinal,
      id: r.id,
      page: r.page,
      time: r.time,
      text: r.text,
      from: ['ai', 'page', 'lexicon', 'notation'].includes(r.origin) ? r.origin : '',
      found: r.found === 1 || (r.found == null && !!r.source),
      answer: typeof r.answer === 'string' ? r.answer : '',
      explanation: typeof r.explanation === 'string' ? r.explanation : '',
      source: typeof r.source === 'string' ? r.source : '',
      y: Number.isFinite(r.y) ? r.y : 0,
    }
  }
}
// Bounded projection for the glossary picker and historical benchmark.
function stars(db, terms = false) {
  return Array.from(iterate(db, terms, true))
}
async function lexical(text) {
  if (typeof text !== 'string' || !text.trim() || text.length > 120) return null
  return require('./lexicon.cjs').lookup(text)
}
module.exports = { lexical, stars, speak, stopVoice, iterate }
