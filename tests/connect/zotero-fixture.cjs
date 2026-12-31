'use strict'
// A self-contained source, never the host user's Zotero. Tests deliberately
// keep the object versions at 0 while changing actual bibliographic fields.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { createHash } = require('node:crypto')
const assert = require('node:assert/strict')
const { Store } = require('../../desktop/store.cjs')
const { create } = require('../../desktop/connect/index.cjs')
const sample = fs.readFileSync(path.resolve(__dirname, '../../sample/The-Reading-Gap.pdf'))
const modified = Buffer.concat([sample, Buffer.from('\n% separate bytes for file comparison\n')])
const hash = (data) => createHash('sha256').update(data).digest('hex')
const base = 'http://127.0.0.1:23119/api/'
function source(root, server = 'instanceA') {
  const directory = path.join(root, 'Zotero-stub')
  fs.mkdirSync(directory, { recursive: true })
  const copied = path.join(directory, 'Imported paper.pdf')
  fs.writeFileSync(copied, sample)
  const parent = {
    key: 'ARTICLE2',
    version: 0,
    data: {
      itemType: 'journalArticle',
      title: 'Does reading speed imply understanding?',
      creators: [{ firstName: 'A.', lastName: 'Reader', creatorType: 'author' }],
      DOI: '10.1234/PaperViz',
      extra: 'Citation Key: Reader2026',
      dateAdded: '2026-10-23T14:11:00Z',
    },
  }
  const file = {
    key: 'ATTACH22',
    version: 0,
    data: {
      itemType: 'attachment',
      parentItem: parent.key,
      contentType: 'application/pdf',
      filename: 'Imported paper.pdf',
      dateAdded: '2026-10-23T14:11:32Z',
      dateModified: '2026-10-23T14:11:32Z',
    },
    links: { enclosure: { length: sample.length } },
  }
  const calls = []
  const state = { server, parent, file, calls, copied, picked: 0, errors: [], opened: [] }
  const files = new Map([[file.key, { file, copied }]])
  state.add = (key, filename, bytes) => {
    assert.match(key, /^[A-Z0-9]{8}$/)
    const extra = structuredClone(file)
    extra.key = key
    extra.data.filename = filename
    extra.links.enclosure.length = bytes.length
    const pathForTest = path.join(directory, key + '.pdf')
    fs.writeFileSync(pathForTest, bytes)
    const added = { file: extra, copied: pathForTest }
    files.set(key, added)
    return added
  }
  const electron = {
    dialog: {
      showOpenDialog: async ({ properties, defaultPath }) => {
        state.picked++
        if (properties.includes('openDirectory')) return { filePaths: [state.vault] }
        assert([...files.values()].some((x) => x.copied === defaultPath))
        if (state.pick) return state.pick()
        return { filePaths: [defaultPath] }
      },
    },
    shell: { openExternal: async (url) => state.opened.push(url) },
  }
  async function request(url, options) {
    try {
      assert(url.startsWith(base), 'Requests must stay on fixed local API')
      assert.equal(options.method, 'GET')
      assert.equal(options.redirect, 'error')
      assert.equal(options.headers['Zotero-API-Version'], '3')
      const resource = url.slice(base.length)
      calls.push({ resource, instance: options.headers['Zotero-Server-ID'] || '' })
      if (state.intercept) await state.intercept(resource, options)
      if (state.offline) throw Error('fixtureOffline')
      const headers = { 'Zotero-API-Version': state.api || '3' }
      if (state.server) headers['Zotero-Server-ID'] = state.server
      const prefix = 'users/0/items/'
      const routes = new Map([
        ['', 'ok'],
        [prefix + parent.key, parent],
        [prefix + parent.key + '/children?itemType=attachment', [...files.values()].map((x) => x.file)],
      ])
      for (const [key, child] of files) {
        routes.set(prefix + key, child.file)
        routes.set(prefix + key + '/file/view/url', pathToFileURL(child.copied).href)
      }
      const item = routes.get(resource) ?? null
      assert.notEqual(item, null, 'Unexpected route ' + resource)
      return new Response(typeof item === 'string' ? item : JSON.stringify(item), {
        headers,
        status: state.status || 200,
      })
    } catch (e) {
      if (e.name === 'AssertionError') state.errors.push(e.message)
      throw e
    }
  }
  return { ...{ state, request, electron } }
}
async function fixture(t, { server = 'instanceA', older = false } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pv-reference-')))
  const store = new Store(path.join(root, 'Library'))
  const { state, request, electron } = source(root, server)
  const events = []
  state.vault = path.join(root, 'Vault')
  fs.mkdirSync(state.vault)
  // Match the canonical directory returned by the file chooser, including Windows long names.
  state.vault = await fs.promises.realpath(state.vault)
  const instances = []
  function open(db = store) {
    const client = create({
      dir: root,
      store: db,
      electron,
      zoteroRequest: request,
      send: (event) => events.push(event),
    })
    instances.push(client)
    return client
  }
  let client = open()
  const call = (op, d = {}) => client.invoke('connect.' + op, d)
  t.after(async () => {
    try {
      for (const c of instances) c.close()
      store.close()
    } finally {
      await new Promise((resolve) => setTimeout(resolve, 25))
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    }
    assert.deepEqual(state.errors, [])
  })
  const { bytes, ...link } = await call('attachment', {
    key: state.file.key,
    parent: state.parent.key,
    server,
  })
  if (older)
    for (const key of [
      'server',
      'added',
      'parentAdded',
      'fileModified',
      'fileSize',
      'doi',
      'citationKey',
      'parentVersion',
    ])
      delete link[key]
  const { id } = store.importPDF(bytes, 'Test.pdf', {
    title: link.title,
    author: link.author,
    manual: true,
    zotero: link,
  })
  const clear = () => {
    state.calls.length = 0
    state.picked = 0
    events.length = 0
  }
  clear()
  return {
    root,
    id,
    store,
    events,
    link,
    state,
    call,
    clear,
    open,
    reopen: (db = store) => {
      client.close()
      client = open(db)
    },
    event: (op, data) => client.changed(op, data),
    check: () => call('zoteroCheck', { paper: id }),
    detail: () => call('zoteroDetail', { paper: id }),
    apply: ({ ticket }, desk = false) => call('zoteroApply', { paper: id, ticket, desk }),
    verify: ({ ticket }, add = false) => call('zoteroVerify', { paper: id, ticket, add }),
  }
}
module.exports = { sample, modified, hash, fixture, source }
