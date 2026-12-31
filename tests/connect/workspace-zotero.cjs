'use strict'
// Contract fixture. All requests, including authorization and write calls,
// are answered in this process. No connector or user profile is opened.
const assert = require('node:assert/strict')
const { randomBytes } = require('node:crypto')
const row = (key, name, parent = false, id = 42) => ({
  key,
  version: 3,
  library: { type: 'user', id },
  data: { key, version: 3, name, parentCollection: parent },
})
function fixture() {
  const state = {
    server: 'isolatedTest',
    user: 42,
    keyUser: 42,
    version: 8,
    local: [],
    web: [],
    calls: [],
    errors: [],
    items: [],
    localKey: randomBytes(16).toString('hex'),
    webKey: randomBytes(12).toString('hex'),
  }
  async function request(url, opts) {
    const { method, headers, signal, body } = opts
    const dest = new URL(url)
    const web = dest.origin === 'https://api.zotero.org'
    const path = dest.pathname.replace(/^\/api\//, '/')
    state.calls.push({ web, path, method })
    const rows = web ? state.web : state.local
    const output = (data, status = 200, extra = {}) =>
      Response.json(data, {
        status,
        headers: {
          'Zotero-API-Version': '3',
          ...(!web && state.server && { 'Zotero-Server-ID': state.server }),
          'Last-Modified-Version': String(state.version),
          ...extra,
        },
      })
    try {
      assert(web || url.startsWith('http://127.0.0.1:23119/api/'))
      assert.equal(opts.redirect, 'error')
      assert.equal(headers['Zotero-API-Version'], '3')
      assert(!url.includes(state.webKey) && !url.includes(state.localKey))
      if (web) assert.equal(headers['Zotero-API-Key'], state.webKey)
      else assert.notEqual(headers['Zotero-API-Key'], state.webKey)
      if (state.offline) throw Object.assign(Error('Unavailable'), { expected: true })
      if (state.blocked) return output({}, 403)
      if (web && path === '/keys/current')
        return output({
          userID: state.keyUser,
          access: { user: { library: true, write: !state.readOnly } },
        })
      if (!web && headers['Zotero-Server-ID'] && state.server !== headers['Zotero-Server-ID'])
        return output({}, 412)
      if (!web && path === '/local/authorize') {
        assert.equal(method, 'POST')
        assert.equal(headers['Zotero-Server-ID'], state.server)
        assert.deepEqual(JSON.parse(body), { appName: 'PaperViz' })
        if (state.wait) {
          state.wait.resolve()
          await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }))
        }
        if (state.authorize) return output({ denied: true }, state.authorize)
        if (state.competing) state.version++
        return output({ key: state.localKey, remember: true })
      }
      const item = path.match(/^\/users\/(\d+)\/items(?:\/(top|[A-Z0-9]{8}))?$/)
      if (item) {
        if (method === 'GET' && item[2] === 'top') {
          const tag = dest.searchParams.get('tag')
          const hits = state.items.filter((i) =>
            tag ? i.data.tags.some((t) => t.tag === tag) : i.data.title === dest.searchParams.get('q'),
          )
          return output(hits, 200, { 'Total-Results': String(hits.length) })
        }
        if (method === 'GET') return output(state.items.find((i) => i.key === item[2]))
        assert.equal(headers['Zotero-API-Key'], web ? state.webKey : state.localKey)
        if (!web) assert.equal(headers['Zotero-Server-ID'], state.server)
        if (headers['If-Unmodified-Since-Version'] !== String(state.version)) return output({}, 412)
        const data = JSON.parse(body)[0]
        const result = { key: 'DOCTEST2', library: { type: 'user', id: state.user }, data }
        state.items.push(result)
        state.version++
        if (state.loseReply) throw Object.assign(Error('Lost response'), { expected: true })
        return output({ successful: { 0: result }, failed: {} })
      }
      const match = path.match(/^\/users\/(\d+)\/collections(?:\/([A-Z0-9]{8}))?(\/items\/top)?$/)
      assert(match)
      if (+match[1] && +match[1] !== state.user) return output({}, 400)
      if (match[3])
        return output([
          { key: 'ITEMAAAA', version: 1, data: { itemType: 'book', title: 'Inside the collection' } },
        ])
      if (match[2]) {
        const found = rows.find((r) => r.key === match[2])
        if (!found || state.lostReadback) return output({}, 404)
        return output(found)
      }
      if (method === 'GET') {
        const start = Number(dest.searchParams.get('start'))
        return output(rows.slice(start, start + 100), 200, { 'Total-Results': String(rows.length) })
      }
      assert.equal(method, 'POST')
      assert.equal(headers['Zotero-API-Key'], web ? state.webKey : state.localKey)
      if (!web) assert.equal(headers['Zotero-Server-ID'], state.server)
      assert.deepEqual(JSON.parse(body), [{ name: 'PaperViz', parentCollection: false }])
      if (headers['If-Unmodified-Since-Version'] !== String(state.version)) return output({}, 412)
      if (state.partial) return output({ successful: {}, failed: { 0: { code: 409 } } })
      const result = row('NEWTEST2', 'PaperViz', false, state.user)
      rows.push(result)
      state.version++
      if (state.loseReply) throw Object.assign(Error('Lost response'), { expected: true })
      return output({ successful: { 0: result }, failed: {} })
    } catch (e) {
      if (!e.expected) state.errors.push(e)
      throw e
    }
  }
  return { state, request }
}
module.exports = { fixture, row }
