'use strict'
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { pathToFileURL } = require('node:url')
const { createHash } = require('node:crypto')

function fixture(home, web = false) {
  const dir = path.join(home, 'storage')
  fs.mkdirSync(dir, { recursive: true })
  const collection = {
    key: 'ROOT0001',
    name: 'PaperViz',
    server: web ? '' : 'local-test',
    user: 7,
    parent: '',
    pending: false,
  }
  const secret = 'T'.repeat(32)
  const items = new Map(),
    collections = new Map(),
    calls = []
  let serial = 1,
    version = 0,
    upload
  const state = { dir, items, collection, collections, calls, secret }
  function put(data, bytes, kind = 'items') {
    const key = data.key || String(++serial).padStart(8, 'A')
    const target = kind === 'items' ? items : collections
    const row = {
      key,
      library: { type: 'user', id: 7 },
      version: ++version,
      data: { ...target.get(key)?.data, ...data, key },
    }
    if (bytes) {
      const folder = path.join(dir, key)
      fs.mkdirSync(folder, { recursive: true })
      fs.writeFileSync(path.join(folder, data.filename), bytes)
      row.data.md5 = createHash('md5').update(bytes).digest('hex')
    }
    target.set(key, row)
    return row
  }
  put({ name: 'PaperViz', key: collection.key, parentCollection: false }, null, 'collections')
  async function request(url, options) {
    const { method, headers, body } = options
    const u = new URL(url),
      route = u.pathname.replace(/^\/api\//, '/').replace(/^\/users\/\d+\//, '')
    calls.push([method, route])
    ;(state.queries ??= []).push(route + u.search)
    if (state.offline) throw Error('offline')
    const reply = (data, code = 200, total = 0, v = version) => {
      const options = {
        status: code,
        headers: {
          'Zotero-API-Version': '3',
          'Last-Modified-Version': String(v),
          'Total-Results': String(total),
          ...(!web && { 'Zotero-Server-ID': state.swapped ? 'other' : collection.server }),
        },
      }
      return typeof data === 'string' || code === 204
        ? new Response(data, options)
        : Response.json(data, options)
    }
    if (route === '/local/authorize') return reply({ key: secret, remember: !state.deny })
    if (route === '/keys/current')
      return reply({ userID: state.wrongUser ? 8 : 7, access: { user: { library: true, write: true } } })
    if (route === '/local/uploads/fixture' || u.hostname === 'bucket.s3.amazonaws.com') {
      assert(!headers['Zotero-API-Key'])
      if (state.interrupt === 'transfer') {
        state.interrupt = ''
        throw Error('fault')
      }
      upload = Buffer.from(await body.arrayBuffer())
      if (web) upload = upload.subarray(3, -3)
      return reply({}, 201)
    }
    const [kind, id, part] = route.split('/')
    const rows = kind === 'items' ? items : collections
    const row = rows.get(id)
    if (method === 'GET') {
      if (part === 'children') {
        const result = [...items.values()].filter((r) => r.data.parentItem === id && !r.data.deleted)
        assert.equal(u.searchParams.get('format'), 'versions')
        return reply(Object.fromEntries(result.map((r) => [r.key, r.version])), 200, result.length)
      }
      if (part === 'file') {
        assert(!headers['Zotero-API-Key'])
        return reply(state.badPath || pathToFileURL(path.join(dir, id, row.data.filename)).href)
      }
      if (id) return row ? reply(row, 200, 0, row.version) : reply({}, 404)
      const keys = u.searchParams.get('itemKey')?.split(',')
      const query = u.searchParams.get('itemType')
      const writing = query === 'note || annotation'
      const result = [...rows.values()].filter(
        (r) =>
          !r.data.deleted &&
          (!keys || keys.includes(r.key) || (!web && writing && keys.includes(r.data.parentItem))) &&
          (!query || writing === ['annotation', 'note'].includes(r.data.itemType)),
      )
      if (u.searchParams.get('format') === 'versions')
        return reply(Object.fromEntries(result.map((r) => [r.key, r.version])), 200, result.length)
      const offset = Number(u.searchParams.get('start') || 0)
      return reply(
        result.slice(offset, offset + Number(u.searchParams.get('limit') || 100)),
        200,
        result.length,
      )
    }
    assert.equal(headers['Zotero-API-Key'], secret)
    assert.equal(method, 'POST')
    if (part === 'file') {
      assert.equal(headers['If-None-Match'], '*')
      assert(!row.data.md5)
      const form = new URLSearchParams(body)
      if (!form.has('upload'))
        return reply({
          url:
            state.destination ||
            (web
              ? 'https://bucket.s3.amazonaws.com/object'
              : 'http://127.0.0.1:23119/api/local/uploads/fixture'),
          uploadKey: 'fixture',
          contentType: 'application/octet-stream',
          prefix: web ? 'pre' : '',
          suffix: web ? 'end' : '',
        })
      put(row.data, upload)
      if (state.interrupt === 'register') {
        state.interrupt = ''
        throw Error('lost reply')
      }
      return reply(null, 204)
    }
    assert.equal(+headers['If-Unmodified-Since-Version'], version)
    const [data] = JSON.parse(body)
    const saved = put(data, null, kind)
    if (state.interrupt && state.interrupt === data.itemType) {
      state.interrupt = ''
      throw Error('lost reply')
    }
    return reply({ successful: { 0: saved }, failed: {} })
  }
  return Object.assign(state, { put, request })
}
module.exports = { fixture }
