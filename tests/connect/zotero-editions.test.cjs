'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { fixture, sample, modified, hash } = require('./zotero-fixture.cjs')

test('a confirmed version pair survives a pre-server-ID import without a shared DOI', async (t) => {
  const { id, state, verify, check, call } = await fixture(t, { server: '', older: true })
  fs.writeFileSync(state.copied, modified)
  state.parent.data.DOI = ''
  const other = await verify(await check(), true)
  assert.equal(other.siblings.count, 1)
  assert.equal(other.siblings.items[0].reason, 'comparison')
  assert.equal(other.siblings.items[0].id, hash(modified))
  const reverse = await call('zoteroDetail', { paper: hash(modified) })
  assert.equal(reverse.siblings.items[0].id, id)
  assert.equal(reverse.siblings.items[0].reason, 'comparison')
})
test('a directly confirmed edition stays visible ahead of many more recent supplements and shared DOIs', async (t) => {
  const { id, state, link, store, verify, check, detail } = await fixture(t)
  fs.writeFileSync(state.copied, modified)
  await verify(await check(), true)
  for (let i = 1; i <= 21; i++) {
    const copy = Buffer.concat([sample, Buffer.from('% added exhibit ' + i)])
    const extra = { ...link, key: 'EX' + String(i).padStart(6, '0'), sha256: hash(copy) }
    if (i <= 13) extra.parent = 'ARTICLE5'
    if (i === 20) Object.assign(extra, { key: link.key, server: 'other', comparedWith: id })
    if (i === 21) Object.assign(extra, { key: link.key, parentAdded: '2003-01-01', comparedWith: id })
    store.importPDF(copy, 'exhibit ' + i + '.pdf', { zotero: extra })
    store.db.prepare('UPDATE papers SET updated=? WHERE id=?').run(Date.now() + 100 + i, extra.sha256)
  }
  const { siblings } = await detail()
  assert.equal(siblings.count, 22)
  assert.equal(siblings.items.length, 12)
  assert.equal(siblings.items[0].id, hash(modified))
  assert.equal(siblings.items[0].reason, 'comparison')
  assert.equal(siblings.items.filter((v) => v.reason === 'comparison').length, 1)
  assert.equal(siblings.items[1].reason, 'parent')
  assert.equal(siblings.items.at(-1).reason, 'doi')
})
