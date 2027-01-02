'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')
const { keyOf } = require('./zotero.cjs')
const { candidate } = require('./zotero-file.cjs')

const local = 'http://127.0.0.1:23119/api/'
const cloud = 'https://api.zotero.org/'
const failure = (code, wait) => Object.assign(Error(code), { code, wait })
function check(value, code = 'changed') {
  if (!value) throw failure(code)
}
const stamp = (stat) =>
  [stat.dev, stat.ino, stat.birthtimeNs, stat.size, stat.mtimeNs, stat.ctimeNs].join('/')
async function storageID(dir) {
  const stat = await fs.promises.lstat(dir, { bigint: true })
  check(stat.isDirectory() && path.basename(dir).toLowerCase() === 'storage', 'storage')
  return [stat.dev, stat.ino, stat.birthtimeNs].join('/')
}

// Hash through the same descriptor we read. Never follow links from an API response.
async function digest(file, signal, stage) {
  const before = await fs.promises.lstat(file, { bigint: true })
  check(before.isFile() && before.nlink === 1n && before.size < 4294967296n, 'file')
  const input = await fs.promises.open(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0))
  try {
    const verify = async () => {
      signal.throwIfAborted()
      check(stamp(before) === stamp(await fs.promises.lstat(file, { bigint: true })), 'file')
    }
    check(stamp(before) === stamp(await input.stat({ bigint: true })), 'file')
    const md5 = createHash('md5'),
      sha = createHash('sha256')
    let offset = 0
    const buf = Buffer.allocUnsafe(512 * 1024)
    while (offset < Number(before.size)) {
      signal.throwIfAborted()
      const { bytesRead } = await input.read(buf, 0, buf.length, offset)
      check(bytesRead, 'file')
      const block = buf.subarray(0, bytesRead)
      if (!offset) check(block.subarray(0, 1024).includes('%PDF-'), 'file')
      sha.update(block)
      md5.update(block)
      if (stage) await stage.writeFile(block)
      offset += bytesRead
    }
    await verify()
    check(offset && offset === Number(before.size), 'file')
    return {
      id: sha.digest('hex'),
      md5: md5.digest('hex'),
      size: offset,
      mtime: Number(before.mtimeMs),
      verify,
      stamp: stamp(before),
    }
  } finally {
    await input.close()
  }
}

// The final name is created exclusively. An existing original, even a corrupt
// or unindexed one, must never be replaced by a background task.
async function receive(store, source, signal, commit) {
  const tmp = path.join(store.dir, randomUUID() + '.zotero.tmp')
  const out = await fs.promises.open(tmp, 'wx', 0o600)
  try {
    let info
    try {
      info = await digest(source, signal, out)
      await out.sync()
    } finally {
      await out.close()
    }
    const dest = store.file(info.id)
    await commit(info, (meta) => {
      signal.throwIfAborted()
      check(!store.item(info.id), 'duplicate')
      fs.linkSync(tmp, dest)
      fs.unlinkSync(tmp)
      return store.recordImport(info.id, info.id + '.pdf', meta, null, true)
    })
  } finally {
    await fs.promises.rm(tmp, { force: true })
  }
}

function transport({ request, collection, signal, storage, guard, secret }) {
  const { server, user } = collection,
    web = !server
  const base = (web ? cloud : local) + 'users/' + (web ? user : 0) + '/'
  const call = request || fetch
  const validate = () => {
    signal.throwIfAborted()
    guard()
    check(request || !process.env.PV_HOME, 'isolated')
  }
  async function api(route, { method = 'GET', data, form, version, auth = false, text = false } = {}) {
    validate()
    const headers = { 'Zotero-API-Version': '3' }
    if (server) headers['Zotero-Server-ID'] = server
    if (!auth && (web || method !== 'GET')) {
      check(secret, 'permission')
      headers['Zotero-API-Key'] = secret
    }
    if (version != null) headers['If-Unmodified-Since-Version'] = String(version)
    if (data) headers['Content-Type'] = 'application/json'
    if (form) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded'
      headers['If-None-Match'] = '*'
    }
    const localFile = web && text
    if (localFile) delete headers['Zotero-API-Key']
    const url = localFile
      ? local + 'users/' + user + '/' + route
      : auth
        ? local + 'local/authorize'
        : route === 'keys/current'
          ? cloud + route
          : base + route
    let r
    try {
      r = await call(url, {
        method,
        headers,
        body: form ? new URLSearchParams(form).toString() : data ? JSON.stringify(data) : undefined,
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(auth ? 120000 : 25000)]),
      })
    } catch {
      throw failure('offline')
    }
    validate()
    if (!r.ok)
      throw failure(
        {
          401: 'permission',
          403: 'permission',
          404: 'missing',
          409: 'changed',
          412: 'changed',
          413: 'quota',
          429: 'busy',
        }[r.status] || 'request',
        Number(r.headers.get('Retry-After')),
      )
    check(
      r.headers.get('Zotero-API-Version') === '3' &&
        (!server || r.headers.get('Zotero-Server-ID') === server),
    )
    const raw = r.headers.get('Last-Modified-Version')
    const value = r.status === 204 ? null : text ? await r.text() : await r.json()
    validate()
    return {
      value,
      version: raw === null ? null : Number(raw),
      total: Number(r.headers.get('Total-Results')),
    }
  }
  async function authorize() {
    const { value } = await api('', { method: 'POST', data: { appName: 'PaperViz' }, auth: true })
    check(value?.remember === true && /^[a-zA-Z0-9_-]{32}$/.test(value.key), 'permission')
    secret = value.key
    return secret
  }
  async function root() {
    if (web) {
      check(user && /^[a-zA-Z0-9]{20,64}$/.test(secret), 'permission')
      const { value } = await api('keys/current')
      check(value?.access?.user?.library && value.access.user.write && value.userID === user, 'permission')
    }
    const { value: r } = await api('collections/' + keyOf(collection.key))
    check(
      r?.library?.type === 'user' &&
        (!user || r.library.id === user) &&
        r.key === collection.key &&
        !r.data.deleted &&
        r.data.name === collection.name &&
        (r.data.parentCollection || '') === collection.parent,
      'scope',
    )
  }
  async function item(kind, key, includeTrash = false) {
    const { value: r } = await api(kind + '/' + keyOf(key) + (includeTrash ? '?includeTrashed=1' : ''))
    check(
      r?.key === key &&
        r.library?.type === 'user' &&
        (!user || r.library.id === user) &&
        (includeTrash || !r.data.deleted),
    )
    return r
  }
  async function write(kind, data, version) {
    check(Number.isSafeInteger(version) && version >= 0)
    const { value: r, version: next } = await api(kind, { method: 'POST', data: [data], version })
    check(r && !Object.keys(r.failed || {}).length && Number.isSafeInteger(next))
    const key = keyOf(r.successful?.[0]?.key || r.success?.[0] || r.unchanged?.[0]?.key || r.unchanged?.[0])
    check(!data.key || data.key === key)
    const row = await item(kind, key, !!data.deleted)
    check(!!row.data.deleted === !!data.deleted)
    return { row, version: next }
  }
  async function source(row) {
    check(
      storage &&
        ['imported_file', 'imported_url'].includes(row.data.linkMode) &&
        row.data.contentType === 'application/pdf',
      'storage',
    )
    check((await storageID(storage.dir)) === storage.id, 'storage')
    const dir = path.join(storage.dir, keyOf(row.key))
    const resolved = candidate((await api('items/' + row.key + '/file/view/url', { text: true })).value)
    check(
      resolved && path.dirname(resolved) === dir && path.basename(resolved) === row.data.filename,
      'storage',
    )
    check((await fs.promises.realpath(resolved)) === resolved, 'storage')
    return resolved
  }
  async function upload(row, file, info) {
    const route = 'items/' + keyOf(row.key) + '/file'
    check(
      row.data.linkMode === 'imported_file' && !row.data.md5 && row.data.contentType === 'application/pdf',
    )
    await info.verify()
    const permit = await api(route, {
      method: 'POST',
      form: { md5: info.md5, mtime: info.mtime, filename: row.data.filename, filesize: info.size },
    })
    let { value: u, version } = permit
    if (u.exists !== 1) {
      const url = new URL(u.url)
      check(!url.username && !url.password && typeof u.uploadKey === 'string' && u.uploadKey.length > 0)
      if (web)
        check(
          url.protocol === 'https:' &&
            !url.port &&
            /^(?:[a-z0-9.-]+\.)?s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/.test(url.hostname),
          'destination',
        )
      else {
        check(
          url.origin === 'http://127.0.0.1:23119' || url.origin === 'http://localhost:23119',
          'destination',
        )
        check(
          url.pathname === '/api/local/uploads/' + encodeURIComponent(u.uploadKey) &&
            !url.search &&
            !url.hash,
          'destination',
        )
        url.hostname = '127.0.0.1'
      }
      const blob = await fs.openAsBlob(file)
      await info.verify()
      validate()
      const body = new Blob([u.prefix || '', blob, u.suffix || ''])
      const result = await call(url.href, {
        method: 'POST',
        body,
        headers: { 'Content-Type': u.contentType },
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(300000)]),
      })
      check(result.status === 201, 'upload')
      await info.verify()
      version = (await api(route, { method: 'POST', form: { upload: u.uploadKey } })).version
    }
    const saved = await item('items', row.key)
    check(saved.data.parentItem === row.data.parentItem && saved.data.md5 === info.md5, 'upload')
    return { row: saved, version }
  }
  return { api, authorize, root, item, write, source, upload, web }
}
module.exports = { check, failure, storageID, digest, receive, transport, stamp }
