// Structural audit for the saved results. Re-run the four experiments to
// reproduce measurements. A replay can legitimately change the timings.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const variants = new Set()
const totals = { attempts: 0, accepted: 0, differences: 0, workloads: 0, faster50: 0, halfTime: 0 }
for (const suite of ['search', 'evidence', 'layout', 'translation']) {
  const rows = JSON.parse(readFileSync(new URL(suite + '.json', import.meta.url)))
  assert.equal(rows.length, 50)
  let faster = 0
  for (const [i, row] of rows.entries()) {
    assert.equal(row.id, ++totals.attempts)
    assert.ok(row.candidate && row.task && row.reason)
    assert.equal(typeof row.equal, 'boolean')
    assert.ok(['keep', 'reject'].includes(row.decision))
    assert.ok([row.before, row.after].every((n) => Number.isFinite(n) && n > 0))
    const identity = row.variant || row.source
    assert.ok(
      typeof identity === 'string' && identity.length >= 12 && !variants.has(identity),
      String(row.id),
    )
    variants.add(identity)
    if (!row.equal) totals.differences++
    if (row.decision === 'keep') {
      assert.equal(row.equal, true)
      totals.accepted++
    }
    if (i % 5 !== 4) continue
    assert.ok(rows.slice(i - 4, i + 1).every((other) => other.task === row.task))
    const p = row.production
    assert.ok(p && p.equal !== false && p.before > 0 && p.after > 0)
    const [beforeP95, afterP95] = p.p95 ?? [p.beforeP95, p.afterP95]
    assert.ok(beforeP95 >= p.before && afterP95 >= p.after)
    totals.workloads++
    if (p.before >= 1.5 * p.after) {
      totals.faster50++
      faster++
    }
    if (p.before >= 2 * p.after) totals.halfTime++
  }
  console.log(suite, faster, '/ 10')
}
console.log(totals)

// The application paths are a separate measurement, never counted as rounds.
let workflows = 0,
  paired = 0,
  hits = 0
const median = (a) => {
  const sorted = a.toSorted((x, y) => x - y)
  return (sorted[Math.floor((a.length - 1) / 2)] + sorted[Math.floor(a.length / 2)]) / 2
}
for (const suite of ['desktop', 'library', 'reading', 'connect']) {
  const report = JSON.parse(readFileSync(new URL('workflows-' + suite + '.json', import.meta.url)))
  const rows =
    suite === 'desktop'
      ? Object.keys(report.pairs[0][0]).map((key) => ({
          samples: report.pairs.map((pair) => pair.map((r) => r[key])),
        }))
      : report.results || report.workflows
  for (const row of rows) {
    const pairs = row.pairs || row.samples
    assert.equal(pairs.length, suite === 'desktop' ? 6 : report.count || report.pairs)
    assert.notEqual(row.equal, false)
    for (const pair of pairs) assert(pair.length === 2 && pair.every((v) => Number.isFinite(v) && v >= 0))
    const [a, b] = [0, 1].map((i) => median(pairs.map((p) => p[i])))
    if (suite !== 'desktop') {
      assert(Math.abs(a - row.before) < 0.0011 && Math.abs(b - row.after) < 0.0011, row.task)
    }
    if (a >= b * 1.5) hits++
    workflows++
    paired += pairs.length
  }
}
console.log({ workflows, paired, hits })
