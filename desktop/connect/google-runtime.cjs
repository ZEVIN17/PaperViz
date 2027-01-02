'use strict'
// ACP Registry google/antigravity 1.6.2. Pinned here, never taken from a notice,
// setting or installer argument. Update both platforms together after testing.
const fs = require('node:fs')
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')
const { Readable, Transform } = require('node:stream')
const { pipeline } = require('node:stream/promises')
const { createGunzip } = require('node:zlib')
const version = '1.6.2'
const host = 'https://storage.googleapis.com/antigravity-public/antigravity-cli/1.6.2-5702762789470208/'
const builds = {
  'darwin-arm64': {
    url: host + 'darwin-arm/cli_mac_arm64.tar.gz',
    sha: '4efcdc73c64d8b4021f0eab2b448da902fad8d7398c632fc32de66964e82e59a',
    binary: '9c31842f91de3cdf2ea6569debb2d22784ba75cefe0d7fc010c1153be94e2acd',
    size: 313292080,
    file: 'agy',
  },
  'win32-x64': {
    url: host + 'windows-x64/cli_windows_x64.exe',
    sha: '3f01a04dff7563f0d88090016de55a3efcbc30fce91b129b0e74565474eb1054',
    binary: '3f01a04dff7563f0d88090016de55a3efcbc30fce91b129b0e74565474eb1054',
    file: 'agy.exe',
  },
}
const target = builds[process.platform + '-' + process.arch]
let managed
const checked = new Map()
function location(root) {
  managed = target ? path.join(root, 'google-acp', version, target.file) : undefined
}
function cached(file, stat) {
  return checked.get(file) === [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join('/')
}
function verify(file, build = target) {
  try {
    const stat = fs.lstatSync(file)
    if (!stat.isFile() || stat.size > 530000000) return false
    if (cached(file, stat)) return true
    const digest = createHash('sha256')
    const fd = fs.openSync(file, 'r')
    try {
      const buf = Buffer.alloc(1024 * 1024)
      for (;;) {
        const n = fs.readSync(fd, buf)
        if (!n) break
        digest.update(buf.subarray(0, n))
      }
    } finally {
      fs.closeSync(fd)
    }
    if (digest.digest('hex') !== build.binary) return false
    checked.set(file, [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join('/'))
    return true
  } catch {
    return false
  }
}
function available() {
  if (managed && verify(managed)) return managed
}
// The pinned Mac archive has exactly one file. Copy just its bytes, never
// interpret paths, symlinks or file permissions from a downloaded archive.
function stripTar(size) {
  let offset = 0,
    header = Buffer.alloc(0)
  return new Transform({
    transform(chunk, _, done) {
      if (header.length < 512) {
        header = Buffer.concat([header, chunk.subarray(0, 512 - header.length)])
        if (
          header.length === 512 &&
          (header.subarray(0, 100).toString().replace(/\0+$/, '') !== 'antigravity' ||
            parseInt(header.subarray(124, 136).toString(), 8) !== size ||
            ![0, 48].includes(header[156]))
        )
          return done(Error('Unexpected archive'))
      }
      const start = Math.max(0, 512 - offset),
        end = Math.min(chunk.length, size + 512 - offset)
      if (end > start) this.push(chunk.subarray(start, end))
      offset += chunk.length
      done(offset > size + 1048576 ? Error('Unexpected size') : null)
    },
    flush(done) {
      done(offset >= size + 512 ? null : Error('Incomplete download'))
    },
  })
}
async function install(root, signal, get = fetch, build = target) {
  if (!build)
    throw Error('此平台请使用官方安装指南。 · See the official installation guide for this platform.')
  const parent = path.join(root, 'google-acp')
  const dir = path.join(parent, version),
    file = path.join(dir, build.file)
  for (const folder of [parent, dir]) {
    try {
      fs.mkdirSync(folder, { mode: 0o700 })
    } catch (e) {
      if (e.code !== 'EEXIST') throw e
    }
    if (!fs.lstatSync(folder).isDirectory()) throw Error('Invalid installation folder.')
  }
  if (verify(file, build)) return file
  const raw = path.join(dir, randomUUID() + '.download'),
    ready = raw + '.part'
  const digest = createHash('sha256')
  let bytes = 0
  const hash = new Transform({
    transform(chunk, _, cb) {
      bytes += chunk.length
      if (bytes > 530000000) return cb(Error('Oversized component'))
      digest.update(chunk)
      cb(null, chunk)
    },
  })
  try {
    const response = await get(build.url, {
      signal,
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    })
    if (response.status !== 200 || response.redirected || !response.body) throw Error('Unavailable')
    await pipeline(
      Readable.fromWeb(response.body),
      hash,
      fs.createWriteStream(raw, { flags: 'wx', mode: 0o600 }),
      { signal },
    )
    if (digest.digest('hex') !== build.sha) throw Error('Invalid digest')
    if (build.size)
      await pipeline(
        fs.createReadStream(raw),
        createGunzip(),
        stripTar(build.size),
        fs.createWriteStream(ready, { flags: 'wx', mode: 0o600 }),
        { signal },
      )
    else await fs.promises.rename(raw, ready)
    if (!verify(ready, build)) throw Error('Invalid component')
    signal.throwIfAborted()
    await fs.promises.chmod(ready, 0o700)
    signal.throwIfAborted()
    // A different file in our folder must not be silently replaced.
    await fs.promises.link(ready, file)
    return file
  } catch (err) {
    if (signal.aborted) throw Error('下载已停止 · Download stopped')
    throw Error(
      '组件下载或校验失败，请重试或使用官方安装指南。 · Download or verification failed. Retry or use the installation guide.',
      { cause: err },
    )
  } finally {
    checked.delete(ready)
    for (const f of [raw, ready]) await fs.promises.rm(f, { force: true }).catch(() => {})
  }
}
module.exports = { location, available, install, builds, version, verify, stripTar }
