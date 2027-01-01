'use strict'
const fs = require('node:fs')
const { isAscii, constants } = require('node:buffer')
const mib = 1024 * 1024
const prefix = Buffer.from('{"format":"paperviz/1","rows":')
const boundary = Buffer.from(',"originals":')

// Keep Base64 in a one-byte string even when rows contain non-ASCII text.
// Both cuts are at ASCII delimiters. The prefix plus '}' must be a complete
// root object and the entire suffix a separate JSON object. Nested keys or
// trailing properties fail those checks and fall back to the original parse.
function parse(bytes) {
  if (
    bytes.length >= mib &&
    bytes.length <= constants.MAX_STRING_LENGTH &&
    bytes.at(-1) === 125 &&
    bytes.subarray(0, prefix.length).equals(prefix)
  ) {
    const i = bytes.indexOf(boundary, prefix.length)
    if (i >= prefix.length && bytes[i + boundary.length] === 123 && !isAscii(bytes.subarray(0, i))) {
      try {
        const pack = JSON.parse(bytes.toString('utf8', 0, i) + '}')
        pack.originals = JSON.parse(bytes.toString('utf8', i + boundary.length, bytes.length - 1))
        return pack
      } catch {}
    }
  }
  return JSON.parse(bytes.toString('utf8'))
}

function readBackup(file) {
  return parse(fs.readFileSync(file))
}

module.exports = { parse, readBackup }
