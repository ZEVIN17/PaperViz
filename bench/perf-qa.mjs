// Local Related pages path used by Chat on draft edits. No account or provider.
// node bench/perf-qa.mjs tmp/perf-start [--bert]
// --bert uses the same pinned 16-page paper as bench/research-typing.mjs.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { papers, prepare } from './research-papers.mjs'

const baseline = process.argv[2]
assert(baseline && !baseline.startsWith('--'), 'Supply a snapshot of the prior source tree')
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const arms = []
for (const root of [baseline, '.']) {
  const file = resolve(root, 'src/research.js')
  const numbers = resolve(root, 'src/numeric-sources.js')
  const { selectEvidence } = await import(pathToFileURL(file))
  const { numericSources } = await import(pathToFileURL(numbers))
  arms.push({
    selectEvidence,
    numericSources,
    sha256: hash(readFileSync(file)),
    numericSha256: hash(readFileSync(numbers)),
  })
}
const bert = process.argv.includes('--bert')
const corpus = bert
  ? (await prepare(new Set(), { bert: papers.bert })).bert
  : (
      await prepare(
        new Set(),
        {
          'The-Reading-Gap': {
            sha256: '0143f52c118d7fd04b488254864fbebf2bc141657c2ff007dbbba469ea6f856a',
            count: 4,
          },
        },
        'sample',
      )
    )['The-Reading-Gap']

// The existing lab's bilingual questions, including incomplete words and deletions.
const drafts = [
  'Would removing the pre-training stage affect generalization on a different task?',
  '这里描述的模型微调方法和实验数据集有哪些局限？',
  'Which benchmark and test split was used to compare question answering accuracy?',
  'Summarize ablation results and model size limitations for the language model.',
]
const edits = drafts.flatMap((s) => {
  const prefixes = Array.from(s, (_, i) => s.slice(0, i + 1))
  return [...prefixes, ...prefixes.slice(-9, -1).reverse()]
})
const quantile = (values, q) => values.slice().sort((a, b) => a - b)[Math.ceil(q * values.length) - 1]
const pagesFor = (n) =>
  Array.from({ length: n }, (_, i) => {
    const p = corpus[i % corpus.length]
    return n === corpus.length ? { ...p } : { num: i + 1, body: p.body + '\n' + i }
  })
function run(fn, n) {
  const pages = pagesFor(n)
  const times = [],
    digest = createHash('sha256')
  for (const draft of edits) {
    const start = performance.now()
    const result = fn(pages, draft, 3)
    times.push(performance.now() - start)
    digest.update(JSON.stringify(result))
  }
  return { times, digest: digest.digest('hex') }
}
function summary(rows) {
  const all = rows.flatMap((r) => r.times)
  return {
    firstIndexedMedianMs: quantile(
      rows.map((r) => r.times[1]),
      0.5,
    ),
    p50Ms: quantile(all, 0.5),
    p95Ms: quantile(all, 0.95),
    p99Ms: quantile(all, 0.99),
    meanPassMs: all.reduce((a, b) => a + b, 0) / rows.length,
  }
}
const report = {
  node: process.version,
  platform: process.platform,
  arch: process.arch,
  researchJs: arms.map((a) => a.sha256),
  numericSourcesJs: arms.map((a) => a.numericSha256),
  pagesSha256: hash(JSON.stringify(corpus)),
  drafts,
  edits: edits.length,
  rounds: 5,
  results: [],
  numeric: [],
}
for (const n of [corpus.length, 500]) {
  const measurements = [[], []]
  for (let round = -2; round < report.rounds; round++) {
    const pair = []
    for (const index of round % 2 ? [1, 0] : [0, 1]) {
      pair[index] = run(arms[index].selectEvidence, n)
      if (round >= 0) measurements[index].push(pair[index])
    }
    assert.equal(pair[1].digest, pair[0].digest)
  }
  const [before, after] = measurements.map(summary)
  report.results.push({
    pages: n,
    before,
    after,
    p95Ratio: before.p95Ms / after.p95Ms,
    throughputRatio: before.meanPassMs / after.meanPassMs,
    digest: measurements[0][0].digest,
  })
}
// Numeric concordance at the six-cited-page limit. Include both no matches
// and a match near the end of each page. Time only the click handler's lookup.
const refs = Array.from({ length: 6 }, (_, i) => '[p. ' + (i + 1) + ']').join(' ')
const question = { role: 'user', scope: 'whole', page: 1, content: 'Check the measurement.' }
const reply = { role: 'assistant', scope: 'whole', page: 1, content: '99.9 ' + refs }
for (const suffix of ['99.9', '0.00']) {
  const pages = Array.from({ length: 6 }, (_, i) => {
    const body = '0.22 '.repeat(6552) + suffix
    return { num: i + 1, body, blocks: [{ text: body, y: 0.5 }] }
  })
  const times = [[], []]
  for (let round = -2; round < report.rounds; round++) {
    for (let i = 0; i < 20; i++) {
      const pair = []
      for (const side of (round + i) % 2 ? [1, 0] : [0, 1]) {
        const start = performance.now()
        pair[side] = arms[side].numericSources(reply, question, pages, '99.9')
        const ms = performance.now() - start
        if (round >= 0) times[side].push(ms)
      }
      assert.deepEqual(pair[1], pair[0])
      assert.equal(pair[0].hits.length, suffix === '99.9' ? 6 : 0)
    }
  }
  const [before, after] = times.map((values) => quantile(values, 0.95))
  report.numeric.push({
    hits: suffix === '99.9' ? 6 : 0,
    characters: pages[0].body.length * pages.length,
    lookups: times[0].length,
    beforeP95Ms: before,
    afterP95Ms: after,
    p95Ratio: before / after,
  })
}
console.log(JSON.stringify(report, null, 2))
