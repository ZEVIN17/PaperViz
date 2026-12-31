'use strict'
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const root = path.resolve(__dirname, '..')
const hash = (b) => createHash('sha256').update(b).digest('hex')
const lib = path.join(root, 'desktop/lexicon.cjs')
const data = path.join(root, 'desktop/lexicon-data')
const manifest = require('../desktop/lexicon-data/manifest.json')
const cases = require('../tests/translation-layout/cc0.json')
const frequency = path.join(root, 'tmp/lexicon/frequency.txt')
const url =
  'https://raw.githubusercontent.com/hermitdave/FrequencyWords/525f9b560de45753a5ea01069454e72e9aa541c6/content/2018/en/en_50k.txt'
const stats = (times) => {
  const sorted = times.slice().sort((a, b) => a - b)
  const pct = (p) => Math.round(sorted[Math.ceil(p * sorted.length) - 1] * 10000) / 10000
  return {
    samples: times.length,
    medianMs: pct(0.5),
    p95Ms: pct(0.95),
    p99Ms: pct(0.99),
    maxMs: pct(1),
    below10ms: times.filter((t) => t < 10).length,
  }
}
async function main() {
  const first = []
  for (let i = 0; i < 12; i++) {
    const query = [
      'research',
      'experiment',
      'ablation study',
      'researchers',
      'analyses',
      'reading',
      'methods',
      'we',
      'AI',
      'significant',
      'neural network',
      'machine learning',
    ][i]
    first.push(
      +execFileSync(process.execPath, [
        '-e',
        "const s=performance.now();require(process.argv[1]).lookup(process.argv[2]).then(x=>{if(!x)throw Error('Missing entry');console.log(performance.now()-s)})",
        lib,
        query,
      ]),
    )
  }
  const { lookup } = require(lib)
  const sample = cases.pages
    .flat()
    .flatMap((row) => row.text.match(/[A-Za-z]+(?:-[A-Za-z]+)*/g) || [])
    .map((w) => w.toLowerCase())
  async function coverage(words) {
    const times = []
    let hits = 0,
      ipa = 0
    for (const word of words) {
      const t = performance.now()
      const e = await lookup(word)
      times.push(performance.now() - t)
      if (e) hits++
      if (e?.phonetic) ipa++
    }
    return { tokens: words.length, hits, rate: hits / words.length, ipa, latency: stats(times) }
  }
  const manifestFile = path.join(data, 'manifest.json')
  const results = {
    recordedAt: new Date().toISOString(),
    platform: process.platform,
    arch: process.arch,
    node: process.version,
    engine: hash(fs.readFileSync(lib)),
    manifest: hash(fs.readFileSync(manifestFile)),
    packagedBytes: fs
      .readdirSync(data)
      .reduce((total, f) => total + fs.statSync(path.join(data, f)).size, 0),
    ...manifest.stats,
    chunks: manifest.parts.length,
    cold: stats(first),
    sample: {
      pdf: cases.input,
      tokens: await coverage(sample),
      unique: await coverage([...new Set(sample)]),
    },
    repeated: await coverage(Array(2000).fill('sample')),
  }
  if (process.argv.includes('--frequency')) {
    if (!fs.existsSync(frequency)) {
      fs.mkdirSync(path.dirname(frequency), { recursive: true })
      execFileSync('curl', ['-fLsS', '--proto', '=https', url, '-o', frequency])
    }
    const bytes = fs.readFileSync(frequency)
    assert.equal(hash(bytes), '5351ff405b1126ef555791dd4d9798a48e3e9a501a9fc481a9da957752cfb458')
    const words = bytes
      .toString('utf8')
      .trim()
      .split('\n')
      .map((x) => x.split(' ')[0])
    assert.equal(words.length, 50000)
    results.frequency = {
      url,
      sha256: hash(bytes),
      top1000: await coverage(words.slice(0, 1000)),
      top10000: await coverage(words.slice(0, 10000)),
    }
  }
  results.boundary =
    'Cold includes requiring the module in each fresh Node process. Excludes process startup. OS cache retained. Timings include the real path, integrity verification, decompression, parsing, cache and any alias lookup. No UI rendering or IPC. Coverage measures presence of Chinese glosses, not semantic accuracy.'
  fs.writeFileSync(path.join(root, 'docs/LEXICON-results.json'), JSON.stringify(results, null, 2) + '\n')
  console.log(results)
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
