'use strict'
// Only a small index and the chunks near the selected headword are needed.
// Keep untrusted selections out of paths, IPC logs and persistent state.
const path = require('node:path')
const { readFile } = require('node:fs/promises')
const { gunzip } = require('node:zlib')
const { promisify } = require('node:util')
const { createHash } = require('node:crypto')
const decompress = promisify(gunzip)
const root = path.join(__dirname, 'lexicon-data')
const recent = new Map()
let manifest
const index = async () =>
  (manifest ??= readFile(path.join(root, 'manifest.json'), 'utf8')
    .then(JSON.parse)
    .catch((e) => {
      manifest = null
      throw e
    }))

function normalize(raw) {
  if (typeof raw !== 'string' || raw.length > 320) return ''
  if (raw.length <= 140 && /^[a-z]+$/i.test(raw)) return raw
  const clean = raw
    .normalize('NFKC')
    .replace(/[\u00ad\u200b\u2060\ufeff]/g, '')
    .replace(/[‘’ʼ`]/g, "'")
    .replace(/[‐‑‒–—−]/g, '-')
    .replace(/-\s*[\r\n]\s*(?=[a-z])/g, '')
    .replace(/\s+/g, ' ')
    .replace(
      /^[\s"'“”([{〈《「『【,.;:!?。？！、，；：]+|[\s"'“”)\]}〉》」』】,;:!?。？！、，；：]+$/gu,
      '',
    )
    .trim()
  if (
    clean.length > 140 ||
    !/[a-z]/i.test(clean) ||
    !/^[\p{Script=Latin}\p{M}0-9 &'+./-]+$/u.test(clean) ||
    clean.includes('..') ||
    clean.includes('//')
  )
    return ''
  return clean
}
async function row(key) {
  const { parts } = await index()
  let left = 0,
    right = parts.length
  while (left < right) {
    const mid = (left + right) >>> 1
    if (parts[mid][0] <= key) left = mid + 1
    else right = mid
  }
  if (!left) return
  const part = left - 1
  let load = recent.get(part)
  if (load) recent.delete(part)
  else {
    const file = path.join(root, part.toString(16).padStart(3, '0') + '.gz')
    load = readFile(file)
      .then(async (bytes) => {
        if (createHash('sha256').update(bytes).digest('hex') !== parts[part][1])
          throw Error('Dictionary data damaged')
        return JSON.parse((await decompress(bytes, { maxOutputLength: 2 * 1024 * 1024 })).toString('utf8'))
      })
      .catch((e) => {
        if (recent.get(part) === load) recent.delete(part)
        throw e
      })
  }
  recent.set(part, load)
  if (recent.size > 18) recent.delete(recent.keys().next().value)
  const entries = await load
  if (Object.hasOwn(entries, key)) return entries[key]
}
const sources = ['PaperViz', 'KOReader Dicts', 'Wiktionary', 'CMUdict']
async function lookup(text) {
  const selected = normalize(text)
  if (!selected) return null
  const base = selected.toLowerCase()
  const plain = base.replace(/\.$/, '')
  const candidates = new Set([base, plain])
  if (plain.includes('.')) candidates.add(plain.replaceAll('.', ''))
  if (/'s$/.test(plain)) candidates.add(plain.slice(0, -2))
  if (plain.includes('-')) {
    candidates.add(plain.replaceAll('-', ' '))
    candidates.add(plain.replaceAll('-', ''))
  } else if (plain.includes(' ')) candidates.add(plain.replaceAll(' ', '-'))
  for (const key of candidates) {
    let entry = await row(key)
    if (!entry) continue
    if (typeof entry === 'string') entry = await row(entry)
    if (!Array.isArray(entry)) continue
    const variant =
      entry.find((item) => item[0] === selected || item[0] === selected.replace(/\.$/, '')) || entry[0]
    const [head, phonetic, mask, meanings] = variant
    const source = sources.filter((_, n) => mask & (1 << n)).join(' · ')
    const form = plain !== head.toLowerCase().replace(/\.$/, '') ? selected.replace(/\.$/, '') : undefined
    return { head, phonetic, source, meanings: meanings.slice(), ...(form ? { form } : {}) }
  }
  return null
}
module.exports = { lookup, normalize }
