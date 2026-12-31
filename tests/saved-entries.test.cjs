const { test } = require('node:test')
const assert = require('node:assert/strict')
const { DatabaseSync } = require('node:sqlite')
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path')
const { savedPage, exportSaved } = require('../desktop/saved-entries.cjs')
const { markdown } = require('../desktop/lens-markdown.cjs')

function snapshot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-export-'))
  const db = new DatabaseSync(':memory:')
  t.after(() => {
    db.close()
    fs.rmSync(root, { recursive: true, force: true })
  })
  db.exec(
    "CREATE TABLE papers(id,title,deleted); CREATE TABLE records(paper,kind,id,value); INSERT INTO papers VALUES('x','论文',0),('y','B',1)",
  )
  const put = db.prepare("INSERT INTO records VALUES(?,'history','lens-v1',?)")
  const file = path.join(root, 'terms.md')
  const record = { text: 'naïve', from: 'ai', id: 'one', page: 1, found: true, answer: '天真', star: true }
  const write = (answer) => {
    db.exec('DELETE FROM records')
    put.run('x', JSON.stringify({ entries: [{ ...record, answer }] }))
    put.run('y', JSON.stringify({ entries: [record] }))
  }
  write('天真')
  return { db, root, file, write }
}
test('same row count but changed content between the preview and save leaves the file intact', (t) => {
  const { db, root, file, write } = snapshot(t)
  fs.writeFileSync(file, 'old content')
  const { version } = savedPage(db, {})
  write('new definition')
  assert.throws(() => exportSaved(db, { file, version, lang: 'en' }), /Entries changed/)
  assert.deepEqual(fs.readdirSync(root), ['terms.md'])
  assert.equal(fs.readFileSync(file, 'utf8'), 'old content')
})
test('decomposed accents find a saved term, excluding trash and using identical link escaping in streaming Markdown', (t) => {
  const { db, file, write } = snapshot(t)
  write('定义 [x](file:///)\n# heading')
  const q = 'NAI\u0308VE'
  const { items, version, count } = savedPage(db, { q })
  assert.equal(count, 1)
  assert.equal(exportSaved(db, { file, q, version, lang: 'zh' }), 1)
  const text = fs.readFileSync(file, 'utf8')
  assert.equal(
    text,
    markdown(items, '收藏的词句', (zh) => zh),
  )
  assert.match(text, /AI 译文/)
  assert(!text.includes('[x]'))
})
