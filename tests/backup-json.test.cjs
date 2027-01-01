'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { parse, readBackup } = require('../desktop/backup-json.cjs')
const { Store } = require('../desktop/store.cjs')
const { planLibrary, reconnect } = require('../desktop/library-location.cjs')

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-json-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}
const prefix = '{"format":"paperviz/1","rows":'
const originals = '{"pdf":"' + 'A'.repeat(1024 * 1024) + '"}'
const end = ',"originals":' + originals + '}'

function equivalent(raw) {
  let expected
  try {
    expected = JSON.parse(raw)
  } catch (error) {
    assert.throws(() => parse(Buffer.from(raw)), { name: error.name, message: error.message })
    return
  }
  assert.deepEqual(parse(Buffer.from(raw)), expected)
}

test('the large backup reader matches JSON.parse for duplicate keys, embedded labels and nested objects', () => {
  const rows = JSON.stringify({
    id: '中文 🧪',
    literal: ',"originals":{',
    notes: ['文', '𝌆', '\\', '\ud800'],
  })
  for (const head of [
    rows,
    rows + ',"originals":{"other":1}',
    rows + ',"originals" :{"earlier":true}',
    rows + ',"\\u006friginals":{"overwritten":1}',
    rows + ',"rows":{"last":true}',
    rows + ',"__proto__":{"test":"data"}',
    '{"study":"说明","originals":{"inner":true}}',
    '[{"title":"说明","originals":{"nested":true}}]',
    rows + ',"format":"paperviz-web/1"',
    '{"title":"ASCII"}',
  ])
    equivalent(prefix + head + end)
  equivalent('{"originals":' + originals + ',"rows":' + rows + ',"format":"paperviz/1"}')
  equivalent(prefix + rows + end.slice(0, -1) + ',"extra":true}')
  equivalent(prefix + rows + end + '\n')
  equivalent('{"format":"paperviz-web/1","rows":' + rows + end)
  equivalent('{"format":"paperviz/1","rows":{},"originals":{}}')
})

test('a failed split keeps the original parse error and never accepts partial input', () => {
  const text = prefix + '{"title":"中文"}' + end
  for (const s of [
    text + '}',
    text.slice(0, -1),
    text.slice(0, -7) + '}',
    text + ' tail',
    text.replace('"title"', 'title'),
    text.replace(',"originals":', ',,"originals":'),
    text.replace(',"originals":', ',"originals":{"outer":'),
    '\ufeff' + text,
    '',
    '[]',
  ])
    equivalent(s)
})

test('reading the selected file preserves UTF-8 decoding and filesystem errors', (t) => {
  const file = path.join(fixture(t), 'backup.json')
  assert.throws(() => readBackup(file), { code: 'ENOENT' })
  for (const tail of [[0xe2, 0x82, 0xac], [0xf0, 0x9f, 0x93, 0x96], [0xf0, 0x9f], [0xc0, 0x80], [0xff]]) {
    const bytes = Buffer.concat([
      Buffer.from(prefix + '{"title":"中文'),
      Buffer.from(tail),
      Buffer.from('"}' + end),
    ])
    fs.writeFileSync(file, bytes)
    assert.deepEqual(readBackup(file), JSON.parse(fs.readFileSync(file, 'utf8')))
  }
})

test('both merge and complete recovery retain actual Store contents and enforce original verification', (t) => {
  const dir = fixture(t)
  const source = new Store(path.join(dir, 'source'))
  const merge = new Store(path.join(dir, 'merge'))
  const file = path.join(dir, 'paper.json')
  try {
    const { id } = source.importPDF(
      Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(768 * 1024, 97)]),
      '文章.pdf',
    )
    source.index(id, 1, { body: '📚', blocks: [{ text: '📚' }] })
    source.save(id, 'note', 'n', { html: '<p>说明</p>' })
    const expected = source.backup()
    fs.writeFileSync(file, source.jsonBackup())
    assert.ok(fs.statSync(file).size > 1024 * 1024)
    assert.equal(merge.restoreReport(readBackup(file)).imported, 1)
    assert.equal(merge.restoreReport(readBackup(file)).skipped, 1)
    assert.deepEqual(merge.backup(), expected)
    const target = path.join(dir, 'recovered')
    assert.equal(planLibrary(source, target, { restore: readBackup(file) })(), 'restored')
    const recovered = reconnect(target, () => {})
    try {
      assert.deepEqual(recovered.backup(), expected)
    } finally {
      recovered.close()
    }
    const damaged = readBackup(file)
    damaged.originals[id] = damaged.originals[id].slice(0, -12)
    fs.writeFileSync(file, JSON.stringify(damaged))
    const broken = path.join(dir, 'broken')
    assert.throws(() => planLibrary(source, broken, { restore: readBackup(file) })(), /modified PDF/)
    assert.equal(fs.existsSync(broken), false)
    assert.deepEqual(source.backup(), expected)
  } finally {
    merge.close()
    source.close()
  }
})
