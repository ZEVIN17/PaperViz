'use strict'
// Maintainers only. The released reader never downloads or builds these files.
const fs = require('node:fs')
const { join } = require('node:path')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { gunzipSync, gzipSync } = require('node:zlib')
const { normalize } = require('../desktop/lexicon.cjs')
const assert = require('node:assert/strict')
const basedir = join(__dirname, '../tmp/lexicon')
const destination = join(__dirname, '../desktop/lexicon-data')
fs.mkdirSync(basedir, { recursive: true })
fs.mkdirSync(destination, { recursive: true })
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const cmuBase =
  'https://raw.githubusercontent.com/cmusphinx/cmudict/74790861f652b15e4ac49015a90074ad62a27690/'
const ccBase = 'https://raw.githubusercontent.com/BYVoid/OpenCC/ver.1.1.9/'
const inputs = {}
function input(file, url, hash) {
  const local = join(basedir, file)
  if (!fs.existsSync(local) && process.argv.includes('--download'))
    execFileSync('curl', [
      '--fail',
      '--location',
      '--proto',
      '=https',
      '--retry',
      '2',
      '--max-time',
      '180',
      '-o',
      local,
      url,
    ])
  const data = fs.readFileSync(local)
  assert.equal(digest(data), hash, file + ' source changed. Verify licensing and content before updating.')
  inputs[file] = { url, sha256: hash }
  return data.toString()
}
input(
  'en-zh.zip',
  'https://github.com/DanielGregorini/koreader-dicts/releases/download/v1.5.0/en-zh.zip',
  '910d8fc3bf054f7a36f5db134f0624619711e5b414ebf7de45a3c0e04e98232c',
)
input(
  'wordnet.zip',
  'https://raw.githubusercontent.com/nltk/nltk_data/550b6625bcef1f2abff2ff770a5a0d272c9c6b2a/packages/corpora/wordnet.zip',
  'cbda5ea6eef7f36a97a43d4a75f85e07fccbb4f23657d27b4ccbc93e2646ab59',
)
const unpack = (file) =>
  execFileSync('unzip', ['-p', join(basedir, 'en-zh.zip'), 'en-zh/' + file], {
    maxBuffer: 32 * 1024 * 1024,
  })
const cmu = input(
  'cmudict.dict',
  cmuBase + 'cmudict.dict',
  '81917843c7f44ce2b094ac63873c2c7a4cf802040792c455ba3ca406891c3d22',
)
const words = input(
  'opencc-TSCharacters.txt',
  ccBase + 'data/dictionary/TSCharacters.txt',
  '6b5a0a799bea2bb22c001f635eaa3fc2904310f0c08addbff275477a80ecf09a',
)
const phrases = input(
  'opencc-TSPhrases.txt',
  ccBase + 'data/dictionary/TSPhrases.txt',
  '504169029c43f7f234b8e2ae470720af3657675c5574ff8aa0feb257e1dc5ce2',
)
const cmuLicense = input(
  'CMU-LICENSE',
  cmuBase + 'LICENSE',
  'bd4ce8e44170a5f9f481310ca85c51de3c4f851a65e679b40e603b143bd3542a',
)
const wordnetLicense = input(
  'WordNet-LICENSE',
  'https://wordnetcode.princeton.edu/3.0/LICENSE',
  '7731175a77952e259390b496fab905e57118b8d19ad3a8383c67eee724ff443f',
)
const ccLicense = input(
  'opencc-LICENSE',
  ccBase + 'LICENSE',
  'b534e465949558eec2597b04f5092b5e161236a68dfbfd04d547592ac3964308',
)
const wikiFiles = ['%E8%8B%B1%E8%AA%9E', '%E8%8B%B1%E8%AF%AD']
const wikiHashes = [
  '6df5432e5eb8d1aa6d2c26d3aaaa11f4115974024c57c0be06ba75b566c7248c',
  '812dff557e0fe527da4eee828205abccb19d51b6dfbfd3f8e39fa460d883c59b',
]
const mapping = new Map(
  (words + '\n' + phrases)
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => line.split(/\s+/).slice(0, 2)),
)
const simplify = (s) => {
  let out = ''
  for (let i = 0; i < s.length;) {
    let n = Math.min(5, s.length - i)
    while (n > 1 && !mapping.has(s.slice(i, i + n))) n--
    const key = s.slice(i, i + n)
    out += mapping.get(key) || key
    i += n
  }
  return out
}
const valid = (s) =>
  s.length > 0 &&
  s.length <= 84 &&
  /\p{Script=Han}/u.test(s) &&
  !/[<>{}\[\]#@\\|\u0000-\u001f\u202a-\u202e\ufffd]|https?:|(?:^|\b)www\.|的(?:复数|过去式|过去分词|第三人称|现在分词|比较级|最高级|另一种拼写)/iu.test(
    s,
  )
const entries = new Map(),
  aliases = new Map(),
  phonetics = new Map()
// StarDict .syn includes alternative spellings and cross-references, not just
// grammatical forms. Reject unrelated words even if the upstream index links them.
function regular(word, base) {
  if (!base || base.length < 2) return false
  if (word.startsWith(base)) {
    const suffix = word.slice(base.length)
    if (/^(s|es|ed|d|ing|r|er|st|est|en|n|'s)$/.test(suffix)) return true
    if (suffix[0] === base.at(-1) && /^(ing|ed|er|est)$/.test(suffix.slice(1))) return true
  }
  if (word.startsWith(base.slice(0, -1))) {
    const ending = word.slice(base.length - 1)
    if (base.endsWith('e') && /^ing$/.test(ending)) return true
    if (base.endsWith('y') && /^i(es|ed|er|est)$/.test(ending)) return true
    if (base.endsWith('f') && ending === 'ves') return true
  }
  return false
}
const addForm = (word, head, override = false) => {
  const key = normalize(word).toLowerCase(),
    ref = head.toLowerCase()
  if (key && key !== ref && (override || regular(key, ref)) && (!aliases.has(key) || override))
    aliases.set(key, ref)
}
const cleanHead = (s) =>
  typeof s === 'string' && s === normalize(s) && s.length <= 104 && !/https?[:/]|www\.|\d{7,}/i.test(s)
function add(head, pos, values, source) {
  if (!cleanHead(head)) return
  const selected = values
    .map((s) =>
      simplify(
        s
          .replaceAll('+', '')
          .replace(/^but see /i, '')
          .replace(/[,;；]/g, '，')
          .trim(),
      ),
    )
    .filter(valid)
  if (!selected.length) return
  let e = entries.get(head)
  if (!e) entries.set(head, (e = { mask: 0, gloss: new Map() }))
  if (!e.gloss.has(pos)) e.gloss.set(pos, new Set())
  const group = e.gloss.get(pos)
  for (const d of selected)
    if (group.size < 6 && !group.has(d)) {
      group.add(d)
      e.mask |= source
    }
}
const pronounce = (h, ipa, src) => {
  if (ipa && /^\/[^<>@\[\]{}\\\x00-\x1f]{1,58}\/$/u.test(ipa) && !phonetics.has(h))
    phonetics.set(h, [ipa, src])
}
for (const [head, sound] of Object.entries({
  a: 'ə',
  an: 'æn',
  the: 'ðə',
  to: 'tuː',
  be: 'biː',
  do: 'duː',
  us: 'ʌs',
  US: 'ˌjuːˈɛs',
  reading: 'ˈɹiːdɪŋ',
  read: 'ɹiːd',
  we: 'wiː',
  i: 'aɪ',
  I: 'aɪ',
  model: 'ˈmɒdəl',
  research: 'ɹɪˈsɜːtʃ',
  LLM: 'ˌɛl ɛl ˈɛm',
  NLP: 'ˌɛn ɛl ˈpiː',
  CNN: 'ˌsiː ɛn ˈɛn',
  AI: 'ˌeɪ ˈaɪ',
  PDF: 'ˌpiː diː ˈɛf',
  GPU: 'ˌdʒiː piː ˈjuː',
  CPU: 'ˌsiː piː ˈjuː',
  API: 'ˌeɪ piː ˈaɪ',
  'machine learning': 'məˈʃiːn ˈlɜːnɪŋ',
  'deep learning': 'diːp ˈlɜːnɪŋ',
  'ablation study': 'əˈbleɪʃən ˈstʌdi',
  'language model': 'ˈlæŋɡwɪdʒ ˈmɒdəl',
  'large language model': 'lɑːdʒ ˈlæŋɡwɪdʒ ˈmɒdəl',
  'state of the art': 'ˌsteɪt əv ði ˈɑːt',
  'standard deviation': 'ˌstændəd diːviˈeɪʃən',
}))
  pronounce(head, '/' + sound + '/', 1)
const supplement = fs.readFileSync(join(__dirname, 'lexicon-research.tsv'), 'utf8')
for (const line of supplement.trim().split('\n')) {
  if (line.startsWith('#') || !line.trim()) continue
  const [head, ...groups] = line.trim().split('|')
  assert(cleanHead(head), head)
  for (const g of groups) {
    const i = g.indexOf(' ')
    assert(i > 0, line)
    add(head, g.slice(0, i), [g.slice(i + 1)], 1)
  }
  assert(entries.has(head), line)
}
const original = entries.size
const titles = []
const dict = gunzipSync(unpack('en-zh.dict.dz'), { maxOutputLength: 160 * 1024 * 1024 })
function parse(file, width, callback) {
  const data = unpack(file)
  for (let i = 0; i < data.length;) {
    const end = data.indexOf(0, i)
    assert(end > i)
    const key = data.toString('utf8', i, end),
      number = data.readUInt32BE(end + 1)
    callback(key, number, width === 8 ? data.readUInt32BE(end + 5) : null)
    i = end + 1 + width
  }
}
parse('en-zh.idx', 8, (word, offset, length) => {
  const head = word.replaceAll('&amp;', '&').replaceAll('&#x27;', "'")
  titles.push(head)
  if (!cleanHead(head)) return
  const text = dict.toString('utf8', offset, offset + length)
  const ipa = text.match(/^<div style="color:[^"]+">(\/[^<]+\/)<\/div>/)?.[1]
  pronounce(head, ipa, 2)
  if (entries.get(head)?.mask === 1) return
  let pos = ''
  for (const m of text.matchAll(/<i>([^<]+)<\/i>|<b>([^<]+)<\/b>/g)) {
    if (m[1]) pos = m[1]
    else if (pos) add(head, pos, m[2].split(/, | \//), 2)
  }
})
assert.equal(titles.length, 170953)
parse('en-zh.syn', 4, (word, idx) => {
  if (cleanHead(word) && cleanHead(titles[idx])) addForm(word, titles[idx])
})
const tag = {
  noun: 'n.',
  name: 'prop. n.',
  adj: 'adj.',
  verb: 'v.',
  adv: 'adv.',
  pron: 'pron.',
  det: 'det.',
  conj: 'conj.',
  prep: 'prep.',
  article: 'art.',
  intj: 'interj.',
  num: 'num.',
  particle: 'part.',
  phrase: 'phr.',
  abbrev: 'abbr.',
  classifier: 'cl.',
  symbol: 'sym.',
  contraction: 'contr.',
  prep_phrase: 'phr.',
  proverb: 'prov.',
}
for (let n = 0; n < wikiFiles.length; n++) {
  const file = wikiFiles[n]
  const lines = input(
    file + '.jsonl',
    'https://kaikki.org/zhwiktionary/' + file + '/kaikki.org-dictionary-' + file + '.jsonl',
    wikiHashes[n],
  )
  for (const line of lines.trim().split('\n')) {
    const r = JSON.parse(line)
    if (r.lang_code !== 'en' || !cleanHead(r.word)) continue
    for (const s of r.sounds || []) pronounce(r.word, s.ipa, 4)
    for (const f of r.forms || [])
      if (
        f.tags?.some((t) =>
          ['plural', 'past', 'participle', 'third-person', 'comparative', 'superlative'].includes(t),
        ) &&
        cleanHead(f.form)
      )
        addForm(f.form, r.word)
    if (!Object.hasOwn(tag, r.pos) || entries.get(r.word)?.mask === 1) continue
    for (const s of r.senses || []) {
      if (s.form_of || s.alt_of) continue
      add(
        r.word,
        tag[r.pos],
        (s.glosses || []).slice(-1).map((g) => g.replace(/[。，；]+$/, '')),
        4,
      )
    }
  }
}
// CMU pronunciation is an American English fallback. Convert stressed ARPABET,
// placing a stress mark before the syllable onset, and keep only first variants.
const phonemes = {
  AA: 'ɑ',
  AE: 'æ',
  AH: 'ʌ',
  AO: 'ɔ',
  AW: 'aʊ',
  AY: 'aɪ',
  EH: 'ɛ',
  ER: 'ɝ',
  EY: 'eɪ',
  IH: 'ɪ',
  IY: 'i',
  OW: 'oʊ',
  OY: 'ɔɪ',
  UH: 'ʊ',
  UW: 'u',
  CH: 'tʃ',
  DH: 'ð',
  G: 'ɡ',
  HH: 'h',
  JH: 'dʒ',
  NG: 'ŋ',
  R: 'ɹ',
  SH: 'ʃ',
  TH: 'θ',
  Y: 'j',
  ZH: 'ʒ',
}
const clusters = new Set(
  'pl pɹ bl bɹ tɹ dɹ kl kɹ kw ɡl ɡɹ ɡw fl fɹ θɹ ʃɹ sp st sk sm sn sl sw spl spɹ stɹ skɹ skw tw dw fj vj mj pj bj kj hj'.split(
    ' ',
  ),
)
function phonetic(arpa) {
  let syllables = 0,
    out = '',
    pending = []
  const tokens = arpa.trim().split(/\s+/)
  const multiple = tokens.filter((t) => /\d/.test(t)).length > 1
  for (const token of tokens) {
    const part = token.replace(/\d$/, ''),
      sound = phonemes[part] || part.toLowerCase()
    if (!/\d$/.test(token)) {
      pending.push(sound)
      continue
    }
    const stress = token.at(-1)
    while (syllables && pending.length > 1 && !clusters.has(pending.join(''))) out += pending.shift()
    if (pending[0] === 'ŋ') out += pending.shift()
    out +=
      (multiple && stress !== '0' ? (stress === '1' ? 'ˈ' : 'ˌ') : '') +
      pending.join('') +
      (token === 'AH0' ? 'ə' : token === 'ER0' ? 'ɚ' : sound)
    pending = []
    syllables++
  }
  return syllables ? '/' + out + pending.join('') + '/' : ''
}
for (const line of cmu.split('\n')) {
  const parts = line.split(' #')[0].split(' ')
  if (!parts[0] || parts[0].includes('(') || phonetics.has(parts[0])) continue
  pronounce(parts[0], phonetic(parts.slice(1).join(' ')), 8)
}
for (const file of ['adv', 'adj', 'verb', 'noun']) {
  const exceptions = execFileSync(
    'unzip',
    ['-p', join(basedir, 'wordnet.zip'), 'wordnet/' + file + '.exc'],
    { encoding: 'utf8' },
  )
  for (const line of exceptions.trim().split('\n')) {
    const [word, ...variants] = line.replaceAll('_', ' ').trim().split(/\s+/)
    const head = variants.find((v) => entries.has(v))
    if (head && !line.includes('_') && cleanHead(word)) addForm(word, head, true)
  }
}
const built = new Map()
for (const [head, record] of entries) {
  const key = head.toLowerCase()
  const [ipa, mask] = phonetics.get(head) || ['', 0]
  const definitions = [...record.gloss]
    .slice(0, 5)
    .map(([pos, gloss]) => pos + ' ' + [...gloss].join('，').slice(0, 155))
  if (!built.has(key)) built.set(key, [])
  built.get(key).push([head, ipa, record.mask | mask, definitions])
}
for (const [key, variants] of built)
  variants.sort(
    (a, b) => Number(b[0] === key) - Number(a[0] === key) || Number(!!(b[2] & 1)) - Number(!!(a[2] & 1)),
  )
const stats = {
  headwords: entries.size,
  headKeys: built.size,
  original,
  withIPA: 0,
  phrases: 0,
  abbreviations: 0,
  aliases: 0,
}
for (const variants of built.values())
  for (const [head, ipa, , defs] of variants) {
    if (ipa) stats.withIPA++
    if (head.includes(' ')) stats.phrases++
    if (defs.some((d) => d.startsWith('abbr.'))) stats.abbreviations++
  }
const forms = {
  analyses: 'analysis',
  indices: 'index',
  matrices: 'matrix',
  hypotheses: 'hypothesis',
  criteria: 'criterion',
  phenomena: 'phenomenon',
  corpora: 'corpus',
  appendices: 'appendix',
  children: 'child',
  mice: 'mouse',
  geese: 'goose',
  went: 'go',
  gone: 'go',
  did: 'do',
  does: 'do',
  done: 'do',
  had: 'have',
  has: 'have',
  were: 'be',
  was: 'be',
  been: 'be',
  are: 'be',
  is: 'be',
  am: 'be',
  being: 'be',
  ran: 'run',
  running: 'run',
  better: 'good',
  best: 'good',
  worse: 'bad',
  worst: 'bad',
  found: 'find',
  shown: 'show',
  grew: 'grow',
  taken: 'take',
  wrote: 'write',
  written: 'write',
  thought: 'think',
  studies: 'study',
  measures: 'measure',
  results: 'result',
  models: 'model',
  observations: 'observation',
  approaches: 'approach',
  methods: 'method',
  findings: 'finding',
  papers: 'paper',
  learned: 'learn',
  learnt: 'learn',
  improved: 'improve',
  applied: 'apply',
  applies: 'apply',
  studying: 'study',
  studied: 'study',
  proposes: 'propose',
  experiments: 'experiment',
  features: 'feature',
  used: 'use',
  evaluated: 'evaluate',
  datasets: 'dataset',
  analysed: 'analyse',
  analyzed: 'analyze',
  faster: 'fast',
  fastest: 'fast',
  marks: 'mark',
  numbers: 'number',
  times: 'time',
  readers: 'reader',
  compared: 'compare',
  observed: 'observe',
  things: 'thing',
  years: 'year',
  guys: 'guy',
  made: 'make',
  got: 'get',
  said: 'say',
  took: 'take',
  won: 'win',
  doing: 'do',
  larger: 'large',
  caused: 'cause',
}
for (const [head, record] of entries) {
  if (!(record.mask & 1)) continue
  if (record.gloss.has('n.') && !/(ss|s|ing|ity|ion|ness|ics)$/.test(head)) {
    const plural = /[^aeiou]y$/.test(head)
      ? head.slice(0, -1) + 'ies'
      : /(x|ch|sh)$/.test(head)
        ? head + 'es'
        : head + 's'
    if (!aliases.has(plural)) addForm(plural, head)
  }
  if (record.gloss.has('abbr.') && /^[A-Z]{2,8}$/.test(head)) addForm(head + 's', head)
}
for (const [word, base] of Object.entries(forms))
  if (Array.isArray(built.get(base))) {
    aliases.set(word, base)
    if (built.has(word) && !built.get(word).some((e) => e[2] & 1)) {
      for (const [h, ipa, , defs] of built.get(word)) {
        stats.headwords--
        if (ipa) stats.withIPA--
        if (h.includes(' ')) stats.phrases--
        if (defs.some((d) => d.startsWith('abbr.'))) stats.abbreviations--
      }
      built.delete(word)
    }
  }
stats.headKeys = built.size
for (const [word, head] of aliases)
  if (!built.has(word) && Array.isArray(built.get(head))) {
    built.set(word, head)
    stats.aliases++
  }
const out = { version: 1, stats, parts: [], inputs }
const keys = Array.from(built.keys()).sort()
const chunks = new Set()
for (let i = 0; i < keys.length; i += 800) {
  const slice = keys.slice(i, i + 800)
  const bytes = gzipSync(JSON.stringify(Object.fromEntries(slice.map((k) => [k, built.get(k)]))), {
    level: 8,
  })
  const file = out.parts.length.toString(16).padStart(3, '0') + '.gz'
  chunks.add(file)
  fs.writeFileSync(join(destination, file), bytes)
  out.parts.push([slice[0], digest(bytes), bytes.length])
}
for (const old of fs.readdirSync(destination))
  if (/^[0-9a-f]{3}\.gz$/.test(old) && !chunks.has(old)) fs.unlinkSync(join(destination, old))
fs.writeFileSync(join(destination, 'manifest.json'), JSON.stringify(out, null, 2) + '\n')
const notes = [
  fs.readFileSync(join(__dirname, 'lexicon-notice.txt'), 'utf8'),
  unpack('LICENSE'),
  unpack('ATTRIBUTION'),
  wordnetLicense,
  cmuLicense,
  ccLicense,
]
  .map((s) =>
    s
      .toString()
      .replace(/[ \t]+$/gm, '')
      .trim(),
  )
  .join('\n\n')
fs.writeFileSync(join(destination, 'NOTICE.txt'), notes + '\n')
console.log({ ...stats, chunks: chunks.size, bytes: out.parts.reduce((a, b) => a + b[2], 0) })
