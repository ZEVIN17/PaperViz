'use strict'
const fs = require('node:fs/promises')
const { constants } = require('node:fs')
const { isAbsolute } = require('node:path')
const { fileURLToPath } = require('node:url')
const { createHash } = require('node:crypto')

const invalid = '文件无效或已改变，请重新选择。 · Invalid or changed PDF. Choose it again.'
function candidate(value) {
  try {
    const url = new URL(value.trim())
    if (url.protocol !== 'file:' || url.hostname || url.search || url.hash) return
    const name = fileURLToPath(url)
    if (isAbsolute(name) && !/^[\\/]{2}|[\x00-\x1f]/.test(name) && /\.pdf$/i.test(name)) return name
  } catch {} // An unrecognized location is never a default selection.
}

// This function accepts the native picker's result only. Keep the chosen
// descriptor and path bound to the same regular file during the read.
async function inspect(file, signal, keep) {
  signal.throwIfAborted()
  if (typeof file !== 'string' || !/\.pdf$/i.test(file)) throw Error(invalid)
  const stat = () => fs.lstat(file, { bigint: true })
  const original = await stat()
  if (!original.isFile() || original.size > BigInt(Number.MAX_SAFE_INTEGER)) throw Error(invalid)
  const same = (value) => {
    signal.throwIfAborted()
    if (
      !value.isFile() ||
      ['dev', 'ino', 'size', 'mtimeNs', 'ctimeNs'].some((key) => original[key] !== value[key])
    )
      throw Error(invalid)
  }
  const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0))
  try {
    same(await handle.stat({ bigint: true }))
    const digest = createHash('sha256')
    const length = Number(original.size)
    const header = Buffer.alloc(Math.min(1024, length))
    // Only an explicit import needs bytes for the existing library writer.
    const bytes = keep ? await handle.readFile({ signal }) : undefined
    if (bytes) {
      if (bytes.length !== length) throw Error(invalid)
      bytes.copy(header)
      digest.update(bytes)
    } else {
      const chunk = Buffer.allocUnsafe(Math.min(512 * 1024, length))
      for (let offset = 0; offset < length;) {
        signal.throwIfAborted()
        const { bytesRead } = await handle.read(chunk, 0, Math.min(chunk.length, length - offset), offset)
        if (!bytesRead) throw Error(invalid)
        if (offset < header.length) chunk.copy(header, offset, 0, bytesRead)
        digest.update(chunk.subarray(0, bytesRead))
        offset += bytesRead
      }
    }
    if (!header.includes('%PDF-')) throw Error('无法识别 PDF · Unrecognized PDF.')
    same(await handle.stat({ bigint: true }))
    return { bytes, sha256: digest.digest('hex'), confirm: async () => same(await stat()) }
  } finally {
    await handle.close()
  }
}
module.exports = { candidate, inspect }
