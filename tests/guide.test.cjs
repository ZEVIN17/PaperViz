'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const { Store, hash } = require('../desktop/store.cjs')
const { guide, practiceId } = require('../desktop/guide.cjs')
function library(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'guide-'))
  const store = new Store(home)
  t.after(() => {
    store.close()
    fs.rmSync(home, { recursive: true, force: true })
  })
  return store
}
test('each manual is selectable, has eleven chapters and only valid local destinations', async () => {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const { boxFor } = await import('../src/pdf-links.js')
  for (const lang of ['zh', 'en']) {
    const bytes = fs.readFileSync(path.resolve(__dirname, '../sample/PaperViz-Guide-' + lang + '.pdf'))
    assert(!bytes.includes('file:/') && !bytes.includes('/Users/'))
    const document = await getDocument({ data: new Uint8Array(bytes), isEvalSupported: false }).promise
    try {
      assert.equal(document.numPages, 11)
      const tree = (await document.getOutline()) || []
      const outline = (items) => items.flatMap((item) => [item, ...outline(item.items)])
      const destinations = await Promise.all(
        outline(tree).map(async (item) => {
          assert(item.title.trim())
          const dest = typeof item.dest === 'string' ? await document.getDestination(item.dest) : item.dest
          return 1 + (await document.getPageIndex(dest[0]))
        }),
      )
      assert.deepEqual(
        [...new Set(destinations)],
        Array.from({ length: 11 }, (_, i) => i + 1),
      )
      const links = []
      for (let i = 1; i <= document.numPages; i++) {
        const p = await document.getPage(i)
        const text = (await p.getTextContent()).items.map((i) => i.str).join('')
        assert(text.length >= 120, 'Empty or raster page ' + i)
        const step = {
          2: ['研究回顾', 'Research recap'],
          4: ['从收藏添加术语', 'Add saved terms'],
          10: ['只摘原文', 'Keep quote only'],
          11: ['打开已有书库', 'Open existing library'],
        }[i]
        if (step) {
          const label = step[lang === 'zh' ? 0 : 1]
          assert(text.replace(/\s/g, '').includes(label.replace(/ /g, '')), label)
        }
        if (i === 5) assert(text.includes('12 s') && text.includes('7 s'))
        for (const a of await p.getAnnotations()) {
          assert(a.dest && !a.url && !a.unsafeUrl)
          assert(boxFor(p.getViewport({ scale: 1, rotation: 90 }), a.rect))
          links.push((await document.getPageIndex(a.dest[0])) + 1)
        }
      }
      assert.deepEqual(links, [2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
    } finally {
      await document.loadingTask.destroy()
    }
  }
})
test('folder, paper and marker commit together after a failed setup', (t) => {
  const store = library(t)
  store.db.exec("CREATE TRIGGER stop BEFORE INSERT ON papers BEGIN SELECT RAISE(ABORT,'disk');END")
  assert.throws(() => guide(store, { initial: true, lang: 'zh' }), /disk/)
  assert(!store.get('starter'))
  assert(!store.get('folders'))
  store.db.exec('DROP TRIGGER stop')
  const item = guide(store, { initial: true, lang: 'zh' })
  assert.equal(item.metadata.folder, store.get('folders')[0].id)
  assert.equal(guide(store, { initial: true }), null)
})
test('return visits respect title, language, move, trash and permanent removal', (t) => {
  const store = library(t)
  const book = guide(store, { lang: 'zh', initial: true })
  store.patch(book.id, { title: '研讨课', metadata: { folder: null } })
  assert.equal(guide(store, { lang: 'zh' }).title, '研讨课')
  assert.equal(store.item(book.id).metadata.folder, null)
  const other = guide(store, { lang: 'en' })
  assert.notEqual(other.id, book.id)
  assert.equal(other.metadata.folder, book.metadata.folder)
  store.patch(book.id, { deleted: 1 })
  assert.equal(guide(store, { lang: 'zh' }).deleted, 1)
  store.purge(book.id)
  store.removeFolder(book.metadata.folder)
  assert.equal(guide(store, { lang: 'zh', initial: true }), null)
  assert.equal(store.list().papers.length, 1)
  assert.equal(guide(store, { lang: 'zh' }).metadata.folder, undefined)
  assert.deepEqual(store.get('folders'), [])
})
test('an existing library never acquires a new folder on a routine setup pass', (t) => {
  const store = library(t)
  const file = store.importPDF(Buffer.from('%PDF-A'), 'My own.pdf')
  assert.equal(guide(store, { initial: true, lang: 'en' }), null)
  assert.deepEqual(store.list().papers, [file])
  const book = guide(store, { lang: 'en' })
  assert(!book.metadata.folder)
  assert.equal(store.list().folders.length, 0)
})
test('only the original optional exercise can activate its supplied translation', (t) => {
  const store = library(t)
  const bytes = fs.readFileSync(path.join(__dirname, '../sample/The-Reading-Gap.pdf'))
  assert.equal(practiceId, hash(bytes))
  const decoy = store.importPDF(Buffer.concat([bytes, Buffer.from(' ')]), 'The-Reading-Gap.pdf', {
    practice: true,
  })
  assert(!decoy.metadata.sample && !('practice' in decoy.metadata))
  assert(store.importPDF(bytes, 'rename.pdf', { practice: true }).metadata.sample)
  assert(!library(t).importPDF(bytes, 'article.pdf', { practice: false }).metadata.sample)
})
test('a new device can restore work done in its own copy of the guide', (t) => {
  const source = library(t),
    dest = library(t)
  const item = guide(source, { initial: true, lang: 'zh' })
  source.save(item.id, 'note', 'first', { html: 'original thought' })
  guide(dest, { initial: true, lang: 'zh' })
  const backup = source.backup()
  assert.equal(dest.restore(backup), 1)
  assert.equal(dest.get('folders').length, 1)
  assert.equal(dest.records(item.id).note[0].html, 'original thought')
  dest.save(item.id, 'note', 'first', { html: 'later change' })
  assert.equal(dest.restore(backup), 0)
  assert.equal(dest.records(item.id).note[0].html, 'later change')
})
test('an edited starter folder and a private note survive a duplicate restore', (t) => {
  const source = library(t),
    dest = library(t)
  const item = guide(source, { initial: true, lang: 'en' })
  guide(dest, { initial: true, lang: 'en' })
  dest.set('folders', [{ ...dest.get('folders')[0], name: 'Graduate seminar' }])
  dest.save(item.id, 'note', 'my', { html: 'my own' })
  assert.equal(dest.restore(source.backup()), 0)
  assert.equal(dest.get('folders')[0].name, 'Graduate seminar')
  assert.equal(dest.records(item.id).note[0].html, 'my own')
})
