const test = require('node:test')
const assert = require('node:assert/strict')
const { join } = require('node:path')
const { readFileSync, mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { randomUUID } = require('node:crypto')
const { Store } = require('../desktop/store.cjs')
const { change } = require('../desktop/translation.cjs')
const ocr = require('../desktop/ocr-index.cjs')
const session = import('../src/translation-session.js')
const translator = import('../src/translator.js')
const one = 'zh-1-0'
const two = 'zh-2-0'
const source = 'Dose of 6 mg.'
const original = '剂量为 6 mg。'
const initial = { items: { [one]: original }, sources: { [one]: source } }
function newStore(t) {
  const root = mkdtempSync(join(tmpdir(), 'pv-translation-'))
  const store = new Store(root)
  t.after(() => {
    store.close()
    rmSync(root, { recursive: true, force: true })
  })
  return store
}
function fixture(t) {
  const store = newStore(t)
  const name = 'The-Reading-Gap.pdf'
  const paper = store.importPDF(readFileSync(join(__dirname, '../sample', name)), name).id
  for (const [i, text] of [source, 'Second page'].entries())
    store.index(paper, i + 1, { body: text, blocks: [{ text, y: 0.3 }] })
  const read = () => store.records(paper).tr?.[0]
  const submit = (delta, expected = null, extra) =>
    change(store, { paper, stamp: randomUUID(), value: JSON.stringify(delta), expected, ...extra })
  return { store, paper, read, submit }
}

test('upgrade old translations only after an exact match, preserve both targets and other record fields', async (t) => {
  const { store, paper, submit, read } = fixture(t)
  const legacy = { ...initial, high: { [one]: true }, glossary: 'Unit · 单位', custom: { stored: 1 } }
  store.save(paper, 'tr', 'all', legacy)
  const old = read()
  assert.throws(() => submit(initial), /Translation changed/)
  store.save(paper, 'tr', 'all', { ...legacy, glossary: 'New' })
  assert.throws(() => submit(initial, null, { original: JSON.stringify(old) }), /Translation changed/)
  const { stamp } = submit(
    { items: { 'en-2-0': 'Page two' }, sources: { 'en-2-0': 'Second page' } },
    null,
    { original: JSON.stringify(read()) },
  )
  assert.throws(
    () => submit({ glossary: 'Stale' }, null, { original: JSON.stringify(old) }),
    /Translation changed/,
  )
  const next = submit({ high: { [one]: false }, sources: initial.sources }, stamp)
  assert.throws(() => submit({ glossary: 'late' }, stamp), /Translation changed/)
  assert.deepEqual(read(), {
    id: 'all',
    ...legacy,
    stamp: next.stamp,
    high: { [one]: false },
    glossary: 'New',
    items: { [one]: original, 'en-2-0': 'Page two' },
    sources: { [one]: source, 'en-2-0': 'Second page' },
  })
  assert.deepEqual(new Set(Object.keys(store.records(paper))), new Set(['drafts', 'tr']))
})

test('source mutation, malformed payloads and deleted papers leave every previous value untouched', (t) => {
  const { store, paper, submit, read } = fixture(t)
  const { stamp } = submit(initial)
  const before = read()
  const bad = [
    { items: null, sources: {} },
    { items: {}, sources: {} },
    { high: { [one]: null }, sources: initial.sources },
    { high: { [one]: false } },
    { glossary: null },
    { variants: {} },
    { sources: initial.sources },
    { items: { 'zh-1-01': 'noncanonical' }, sources: { 'zh-1-01': source } },
    { items: { [one]: 'late' }, sources: { [two]: 'other' } },
    { items: { [one]: '  ' }, sources: initial.sources },
    { items: { [one]: 'late', [two]: 'other' }, sources: { [one]: source, [two]: 'stale' } },
    { items: { 'zh-1-6': 'missing' }, sources: { 'zh-1-6': 'missing' } },
  ]
  for (const delta of bad) assert.throws(() => submit(delta, stamp))
  assert.throws(() => submit({ glossary: 'lost' }, stamp, { stamp: 'bad\0key' }))
  assert.throws(() => submit({ glossary: 'lost' }, stamp, { stamp }))
  assert.deepEqual(read(), before)
  store.patch(paper, { deleted: Date.now() })
  assert.throws(() => submit({ glossary: 'lost' }, stamp), /Translation changed/)
  assert.deepEqual(read(), before)
})

test('a failed SQLite transaction rolls back the row, a cancelled queued write never advances the stamp', async (t) => {
  const { store, paper, read } = fixture(t)
  const { translationWriter } = await session
  const sends = []
  const writer = translationWriter(
    undefined,
    (d) => {
      sends.push(d)
      return change(store, { ...d, paper })
    },
    randomUUID,
  )
  await writer.write(initial)
  const before = read()
  store.db.exec(
    "CREATE TEMP TRIGGER fail BEFORE UPDATE ON records BEGIN SELECT RAISE(ABORT, 'simulate failure'); END",
  )
  await assert.rejects(writer.write({ glossary: 'lost' }), /simulate failure/)
  assert.deepEqual(read(), before)
  store.db.exec('DROP TRIGGER fail')
  const pending = writer.write({ glossary: 'saved' })
  const cancelled = writer.write({ items: { [one]: '取消' }, sources: initial.sources }, () => false)
  const final = await pending
  assert.equal(await cancelled, false)
  await writer.idle()
  assert.equal(sends.length, 3)
  assert.equal(sends[2].expected, before.stamp)
  assert.deepEqual(read(), { ...before, stamp: final.stamp, glossary: 'saved' })
})

test('reversing OCR restores the previous translation and mark, including native backup and late identical source rejection', async (t) => {
  const { store, paper, read, submit } = fixture(t)
  const { editionIndex, editionAt, withEdition } = await session
  let index = editionIndex()
  let stamp = null
  function save(delta) {
    const result = submit(delta, stamp)
    stamp = result.stamp
    const old = index
    index = withEdition(index, delta, result.variants)
    assert.deepEqual(index, editionIndex(read()))
    return old
  }
  save(initial)
  save({ high: { [one]: 'linked' }, sources: initial.sources })
  let page = store.pages(paper)[0]
  const lookup = () => editionAt(index, { ...page, ...page.blocks[0], key: one, page: 1 })
  const recognize = (text) => {
    page = ocr.change(store, {
      paper,
      num: 1,
      action: 'accept',
      expected: page,
      result: { text, confidence: 90 },
    })
  }
  const toggle = () => {
    page = ocr.change(store, { paper, num: 1, action: 'switch', expected: page })
  }
  const alt = 'Dose of 8 mg.'
  recognize(alt)
  assert.equal(lookup(), undefined)
  const translated = {
    items: { [one]: '剂量为 8 mg。' },
    sources: { [one]: alt },
    editions: { 1: page.ocrVersion },
  }
  const before = save(translated)
  assert.equal(before[1][one].variants, undefined)
  save({ high: { [one]: true }, sources: { [one]: alt }, editions: { 1: page.ocrVersion } })
  assert.equal(lookup().text, '剂量为 8 mg。')
  assert.equal(lookup().high, true)
  toggle()
  assert.equal(lookup().text, original)
  assert.equal(lookup().high, 'linked')
  toggle()
  assert.equal(lookup().text, '剂量为 8 mg。')
  assert.throws(() => submit(translated, stamp), /Source changed/)
  recognize('Dose of 12 mg.')
  assert.equal(lookup(), undefined)
  save({
    items: { [one]: '剂量为 12 mg。' },
    sources: { [one]: page.blocks[0].text },
    editions: { 1: page.ocrVersion },
  })
  recognize(alt)
  assert.equal(lookup().text, '剂量为 8 mg。')
  assert.equal(read().variants[one].length, 2)
  assert.equal(read().items[one], original)
  const copy = newStore(t)
  copy.restore(store.backup())
  assert.deepEqual(copy.records(paper).tr[0], read())
  assert.deepEqual(copy.pages(paper), store.pages(paper))
})

test('an ambiguous envelope must split, a literal source escape survives and copied failures stay unsaved', async () => {
  const { translateBlocks } = await translator
  const inputs = ['First', 'Second', 'Literal \\n'].map((text, i) => ({ text, key: String(i), page: 1 }))
  const out = {},
    calls = [],
    failures = []
  const run = async (query) =>
    translateBlocks(inputs, {
      active: () => true,
      write: (partial) => Object.assign(out, partial),
      onIssue: (list) => failures.push(...list),
      query: (text) => {
        calls.push(text)
        return query(text)
      },
    })
  await run(() => '⟦PV1⟧ 第一段\\n⟦PV2⟧ 第二段\n⟦PV3⟧ 字面 \\n')
  assert.deepEqual(out, { 0: '第一段', 1: '第二段', 2: '字面 \\n' })
  assert.equal(calls.length, 1)
  for (const k of Object.keys(out)) delete out[k]
  await run((text) =>
    text.startsWith('⟦PV') ? '⟦PV2⟧ 错位\n⟦PV1⟧ 错位\n⟦PV1⟧ 错位' : text === 'First' ? '⟦PV1⟧ 错位' : text,
  )
  assert.deepEqual(out, { 1: 'Second', 2: 'Literal \\n' })
  assert.deepEqual(failures, [{ key: '0', source: 'First', page: 1, issue: 'marker' }])
})

test('hold failures during index growth, retry after source change, pause on three consecutive rejections', async () => {
  const { passageReview } = await session
  const log = []
  let pauses = 0
  const review = passageReview((list) => log.push(...list), () => pauses++)
  const fail = () => review.hold([{ key: one, source }])
  fail()
  assert.equal(review.pending({ key: one, text: source }), false)
  assert.equal(review.pending({ key: one, text: 'new' }), true)
  fail()
  review.saved()
  fail()
  fail()
  assert.equal(pauses, 0)
  fail()
  assert.equal(pauses, 1)
  assert.equal(log.length, 5)
})

test('compact transport is local-model specific, collision-safe, ordered and count-checked', async () => {
  const { compactPassages } = await import('../src/translation-envelope.js')
  const input = '⟦PV1⟧ Paragraph\n⟦PV2⟧ Another'
  const send = (text, model = 'qwen2.5:7b', target = 'zh') => compactPassages(text, model, target)
  const compact = send(input)
  assert.equal(compact.text, '@A Paragraph\n@B Another')
  assert.equal(compact.restore('@A 第一段\r\n\r\n@B 第二段'), '⟦PV1⟧ 第一段\n⟦PV2⟧ 第二段')
  assert.equal(compact.restore('@A ⟦x⟧\n@B x@example.org'), '⟦PV1⟧ ⟦x⟧\n⟦PV2⟧ x@example.org')
  for (const out of [
    '@A 第一段',
    '@A 第一段\n@A 重复',
    '@B 错\n@A 位',
    '@A 空\n@B @B 第二段',
    '@A 段\n@B 第二段\n末尾',
    '@AA 假标\n@B 第二段',
  ])
    assert.equal(compact.restore(out), '')
  for (const value of ['Abstract', 'A title: detail', 'Mail @A', 'P A P E R V I Z', '⟦PV3⟧'])
    assert.equal(send(input.replace('Paragraph', value)), undefined)
  assert.equal(send(input, 'other'), undefined)
  assert.equal(send(input, undefined, 'en'), undefined)
})

test('scientific notation, unit denominators, equation calls and article headings are distinguished', async () => {
  const { checkPassage: check, verbatim } = await translator
  for (const [a, b] of [
    ['An acceleration of 9.81 m/s².', '加速度为 9.81 m/s²。'],
    ['Dose of 6 µg/mL.', '剂量为 6 μg/mL。'],
    ['Heat to 42 ℃.', '加热到 42 °C。'],
    ['2 A paired design', '2 配对设计'],
    ['In 2020 A.D.', '公元 2020 年。'],
    ['Used in Fig. 2(a) and Eq. (4)', '用于图 2a 和式（4）'],
    ['The sample size was n = 42.', '样本量为 n=42。'],
  ])
    assert.equal(check(a, b).text, b, a)
  for (const [a, b] of [
    ['Measured 6 µg/mL.', '测得 6 μg/L。'],
    ['For f(x)=log(z).', '对 f(x)=log(y)。'],
    ['At 3 A the coil warms.', '线圈在 3 时变暖。'],
    ['Compute $x^2 + y$.', '计算 $y^2 + x$。'],
    ['See Table 4.', '见图 4。'],
    ['An effect of 1.3e−4.', '效应为 1.3−4。'],
  ])
    assert.ok(check(a, b).issue, a)
  for (const text of ['x² + y²', 'f(x) = cos(2πx)', 'D = P - A', 'p ≤ 0.05', '\\(x+y\\)'])
    assert.equal(verbatim(text), true, text)
  for (const text of ['Accuracy = 65%', 'The condition is p ≤ 0.05.', '观察值为 n = 14。', 'Результаты'])
    assert.equal(verbatim(text), false, text)
})

test('changed pages invalidate their own values and marks, old snapshots and other pages remain intact', async () => {
  const { editionIndex, editionProjection, withEdition } = await session
  const other = 'Second page'
  const indexed = new Map([
    [1, [{ key: one, page: 1, text: source }]],
    [2, [{ key: two, page: 2, text: other }]],
  ])
  const project = editionProjection(indexed)
  let index = editionIndex(initial)
  const v = project(index)
  assert.equal(v.count, 1)
  index = withEdition(index, { items: { [two]: '第二页' }, sources: { [two]: other } })
  const next = project(index)
  assert.equal(next.count, 2)
  assert.equal(next.high, v.high)
  assert.equal(v.pages.get(1), next.pages.get(1))
  assert.deepEqual(v.pages.get(2), [undefined])
  assert.deepEqual(next.pages.get(2), ['第二页'])
  index = withEdition(index, { high: { [two]: 'linked' }, sources: { [two]: other } })
  const marked = project(index)
  assert.deepEqual(marked.high, { [two]: 'linked' })
  assert.deepEqual(next.high, {})
  const reversed = editionProjection(new Map([[1, [{ key: one, page: 1, text: source, ocrActive: true }]]]))
  const recognized = withEdition(
    index,
    { items: { [one]: '识别版' }, sources: initial.sources },
    { [one]: [{ source, text: '识别版', high: true }] },
  )
  assert.deepEqual(reversed(recognized).pages.get(1), ['识别版'])
  assert.deepEqual(reversed(recognized).high, { [one]: true })
  assert.deepEqual(project(recognized).pages.get(1), [original])
  assert.deepEqual(project(recognized).high, { [two]: 'linked' })
  assert.equal(editionProjection(indexed, () => '离线译文')(index).count, 2)
})

test('comma and decimal chains have no internal measurement starts but retain unit and expression checks', async () => {
  const { checkPassage: check } = await translator
  for (const v of ['1,000', '12,000.75', '12.000,75', '1.25e−6', '1,2,3,4,5']) {
    const text = 'We weighed ' + v + ' mg.'
    const valid = '重量为 ' + v + ' mg。'
    assert.equal(check(text, valid).text, valid)
    assert.equal(check(text, valid.replace('mg', 'kg')).issue, 'unit')
    assert.equal(check('At x = ' + v + '.', '在 y = ' + v + ' 时。').issue, 'formula')
  }
  assert.equal(check('The values are 1, 2 mg.', '数值为 1, 2 kg。').issue, 'unit')
  assert.equal(check('After preparation,3 mL remain.', '制备后剩余 3 μL。').issue, 'unit')
  const list = Array(8192).fill('2').join(',')
  assert.equal(check('Observed ' + list + ' values.', '观测到 ' + list + ' 个值。').issue, undefined)
})

test('combining scientific tokens preserves a narrow caption, uses the existing size, and never hides overflow', async () => {
  const { typeset } = await import('../src/typeset.js')
  const fixture = (value, n = 5) => {
    const rows = Array.from({ length: n }, (_, i) => ({ x: 10, y: 20 + i * 13, end: 94.5, size: 10 }))
    const runs = rows.map((r, i) => ({ ...r, operator: i, key: 'Label', line: i, supported: true }))
    const block = { text: 'English label' }
    const geometry = { runs, obstacles: [], width: 220, height: 180 }
    return typeset(
      { num: 1, blocks: [block], translations: [value] },
      geometry,
      (s) => Array.from(s).length,
      [{ rows, runs, index: 0, block, supported: true }],
    )
  }
  for (const [text, unit] of [
    ['实际测量剂量为 6 mg，条件不变。', '6 mg'],
    ['观察值 p < 0.05，未达到目标。', 'p < 0.05'],
    ['详见本文图 2(b) 与表格。', '图 2(b)'],
  ]) {
    const row = fixture(text).items[0]
    assert.equal(row.kind, 'placed')
    assert.ok(row.fragments.some((f) => f.text.includes(unit)))
    assert.ok(row.fragments.every((f) => f.size === 10 && f.compress === 1 && f.width <= 90))
    assert.equal(
      row.fragments
        .map((f) => f.text)
        .join('')
        .replace(/\s/g, ''),
      text.replace(/\s/g, ''),
    )
  }
  const overflow = fixture('这段材料无法在一行内完整放下。'.repeat(10), 1)
  assert.equal(overflow.items[0].kind, 'note')
  assert.equal(overflow.hidden.size, 0)
  assert.equal(overflow.notes.length, 1)
})

test('passage keys traverse all 71 exercise blocks in both directions without skipping incomplete pages', async () => {
  const { adjacentPassage: next } = await session
  const { pages } = require('./translation-layout/cc0.json')
  const index = new Map(
    pages.map((rows, p) => [
      p + 1,
      rows.map((r, i) => ({
        key: 'zh-' + (p + 1) + '-' + i,
        page: p + 1,
        y: i / rows.length,
        text: r.text,
      })),
    ]),
  )
  const all = [...index.values()].flat()
  assert.equal(all.length, 71)
  const first = next(index, pages, 1, null, 1)
  assert.equal(first, all[0])
  assert.equal(next(index, pages, 1, null, 1, 0.5), all[7])
  for (const [i, b] of all.entries()) {
    assert.equal(next(index, pages, b.page, b, 1), all[i + 1])
    assert.equal(next(index, pages, b.page, b, -1), all[i - 1])
  }
  const a = index.get(1).at(-1),
    c = index.get(3)[0]
  index.delete(2)
  assert.equal(next(index, [{}, null, {}], 1, a, 1), undefined)
  assert.equal(next(index, [{}, { blocks: [] }, {}], 1, a, 1), c)
  assert.equal(next(index, [{}, { blocks: [] }, {}], 3, c, -1), a)
})

test('figure letters stay independent from real units and equations in both translator modes', async () => {
  const { classify } = await import('../src/lens.js')
  const { checkPassage, verbatim } = await translator
  const input = 'In Fig. 2A, the measured current is 3 A.'
  const valid = '图 2(A) 中测得的电流为 3 A。'
  assert.equal(checkPassage(input, valid).text, valid)
  assert.equal(checkPassage(input, valid.replace('3 A', '3 V')).issue, 'unit')
  assert.equal(checkPassage(input, valid.replace('(A)', '(V)')).issue, 'reference')
  assert.equal(checkPassage('Use F = ma.', '使用 F = mb。').issue, 'formula')
  for (const source of ['F = ma', 'E = mc²', 'dx/dt', 'α + β', 'y = mx + b']) {
    assert.equal(verbatim(source), true)
    assert.equal(classify(source), 'formula')
  }
  for (const source of ['The observed ratio was n = 4.', 'If x = 3.', '当 n = 3 时。']) {
    assert.equal(verbatim(source), false)
    assert.notEqual(classify(source), 'formula')
  }
})

test('a linked translation follows undo, layer and source, including old false flags', async () => {
  const { translationHighlights, matchesTranslation } = await import('../src/translation-session.js')
  const native = { page: 1, key: one, text: source }
  const scanned = { ...native, ocrActive: true, ocrVersion: 'new' }
  const nativeMark = { translationKey: one, source }
  const ocrMark = { ...nativeMark, ocrActive: true, ocrVersion: 'former' }
  const project = (value, rows, b) => translationHighlights({ [one]: value }, rows, new Map([[one, b]]))[one]
  assert.equal(project('linked', [nativeMark], scanned), undefined)
  assert.equal(project(true, [], native), true)
  assert.equal(project('linked', [], native), undefined)
  assert.equal(project(false, [nativeMark], native), 'linked')
  assert.equal(project(undefined, [ocrMark], scanned), 'linked')
  assert.equal(matchesTranslation(ocrMark, { ...scanned, text: source + '.' }), false)
  assert.equal(matchesTranslation(nativeMark, { ...native, ocrActive: false }), true)
})

test('text-only OCR never hides native ink in full-page or exported translation layout', async () => {
  const { typeset } = await import('../src/typeset.js')
  const block = { text: 'Identical words', y: 0 }
  const record = { num: 1, ocrActive: true, blocks: [block], translations: ['相同的字词'] }
  const geometry = { width: 540, height: 740, runs: [] }
  const result = typeset(record, geometry, () => { throw Error('tried to measure OCR over native ink') })
  assert.deepEqual(result.notes[0].rects, [])
  assert.equal(result.hidden.size, 0)
  assert.equal(result.requiresPlate, false)
})
