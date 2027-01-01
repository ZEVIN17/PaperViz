'use strict'
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

function binding(env) {
  const repo = env.PV_REPO || ''
  const prefix = env.PV_SITE ? env.PV_SITE.replace(/\/?$/, '/') : ''
  if (!repo && !prefix) return { repo, prefix }
  // These two values are used in HTML attributes, release paths and the sitemap.
  const valid = /^[\w.-]+\/[\w.-]+$/.test(repo) && /^https:\/\/[\w.-]+(?:\/[\w.-]+)*\/$/.test(prefix)
  if (!valid || /(^|\/)\.{1,2}(\/|$)/.test(repo + '/' + prefix))
    throw Error('Use PV_REPO=owner/project together with an HTTPS PV_SITE.')
  return { repo, prefix }
}

function packageNames(version) {
  const label = require('../desktop/version-label.cjs')(version)
  return ['mac-arm64.dmg', 'win-x64.exe'].map((suffix) => 'PaperViz-' + label + '-' + suffix)
}

async function installer(file, out, releaseBase) {
  const name = path.basename(file)
  const source = fs.lstatSync(file)
  if (!source.isFile()) throw Error('Expected an installer file: ' + name)
  const url = (releaseBase || 'downloads/') + name
  const target = releaseBase ? file : path.join(out, url)
  // Hash the bytes the reader will receive. A large installer must never have to
  // fit inside a single Node Buffer. APFS can clone the local copy on write.
  if (!releaseBase) fs.copyFileSync(file, target, fs.constants.COPYFILE_FICLONE)
  const dmg = name.endsWith('.dmg')
  const signature = Buffer.alloc(dmg ? 4 : 2)
  const descriptor = fs.openSync(target, 'r')
  try {
    if (source.size >= 512)
      fs.readSync(descriptor, signature, 0, signature.length, dmg ? source.size - 512 : 0)
  } finally {
    fs.closeSync(descriptor)
  }
  if (signature.toString() !== (dmg ? 'koly' : 'MZ')) throw Error('Incomplete installer: ' + name)
  const digest = crypto.createHash('sha256')
  let bytes = 0
  for await (const chunk of fs.createReadStream(target)) {
    digest.update(chunk)
    bytes += chunk.length
  }
  const after = fs.lstatSync(file)
  if (bytes !== source.size || source.ino !== after.ino || source.mtimeMs !== after.mtimeMs)
    throw Error('Installer changed during the build: ' + name)
  const hash = digest.digest('hex')
  if (releaseBase) {
    const sums = fs.readFileSync(path.join(path.dirname(file), 'SHA256SUMS.txt'), 'utf8').split(/\r?\n/)
    const records = sums.map((line) => line.trim().split(/\s+\*?/)).filter(([, id]) => id === name)
    if (records.length !== 1 || records[0][0] !== hash) throw Error('Release checksum mismatch: ' + name)
  }
  return { name, url, mb: Math.round(bytes / 1e6), hash }
}

module.exports = { binding, packageNames, installer }
