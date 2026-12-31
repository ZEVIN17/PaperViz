// Compare real modules from a pre-iteration source snapshot. Normal replay
// follows the saved decisions, keeping each pair independent of timing noise.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { PDFDocument, PDFName, decodePDFRawStream } from 'pdf-lib'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'

const [base, ...args] = process.argv.slice(2)
assert(base, 'Supply the frozen root containing src and sample')
const finalOnly = args.includes('--final') || args.includes('--production')
const home = 'tmp/iter200/layout'
const read = (f) => readFileSync(f, 'utf8')
const replay = JSON.parse(read(new URL('layout.json', import.meta.url)))
const results = []
const names = [
  'structure',
  'page-geometry',
  'typeset',
  'translation-integrity',
  'pdf-ink',
  'print-text',
  'table',
  'page-labels',
  'classic-info',
  'fast-pages',
]
const initial = Object.fromEntries(names.map((name) => [name, read(join(base, 'src', name + '.js'))]))
const current = { ...initial }
const digest = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16)
const sampleHash = (v) =>
  digest(JSON.stringify(v, (_, item) => (item instanceof Map || item instanceof Set ? [...item] : item)))
const stamp = () => digest(JSON.stringify(current))
const scratch = () => {
  mkdirSync(home, { recursive: true })
  return mkdtempSync(home + '/versions-')
}
const percentile = (v, q = 0.5) => v.toSorted((a, b) => a - b)[Math.ceil(v.length * q) - 1]
const ms = (n) => Number(n.toFixed(5))
function replace(...edits) {
  return (source) => {
    for (const [from, to] of edits) {
      const edited = source.replace(from, to)
      assert.notEqual(edited, source, 'Missing edit anchor ' + from)
      source = edited
    }
    return source
  }
}
const edit = (from, to) => replace([from, to])
const variant = (name, modify, veto) => ({ name, modify, veto })
const anchors = (start, end, to) => (source) => {
  const a = source.indexOf(start),
    b = source.indexOf(end, a + 1)
  assert(a >= 0 && b > a, start)
  return source.slice(0, a) + to + source.slice(b)
}
function place(dir, files) {
  mkdirSync(dir)
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name + '.js'), content)
}
function instance(dir, files, target) {
  if (target === 'pdf-links') {
    const src = files[target]
    const hit = src.slice(src.indexOf('  const jump ='), src.indexOf('  const buttons = links.map'))
    const extra =
      '\nexport { linksFor as inspectLinks }\nexport function testHit(links,surface,view){\n' +
      hit +
      '\n return at\n}\n'
    files = { ...files, [target]: src + extra }
  }
  place(dir, files)
  return import(pathToFileURL(resolve(dir, target + '.js')))
}
const calls = async (fn, n) => {
  let result
  for (let i = 0; i < n; i++) result = await fn()
  return result
}
async function pair(fn, n, size) {
  const durations = [[], []]
  for (let j = -8; j < n; j++) {
    for (const i of j % 2 ? [1, 0] : [0, 1]) {
      const start = performance.now()
      await calls(fn[i], size)
      if (j >= 0) durations[i].push(performance.now() - start)
    }
  }
  const [a, b] = durations
  const halves = [0, n / 2].map((start) =>
    ms(percentile(b.slice(start, start + n / 2)) / percentile(a.slice(start, start + n / 2))),
  )
  return {
    before: ms(percentile(a)),
    after: ms(percentile(b)),
    p95: durations.map((v) => ms(percentile(v, 0.95))),
    wins: b.filter((v, i) => v < a[i]).length,
    halves,
  }
}
function decision(equal, stats, second, veto) {
  const { before, after, wins, p95, halves } = stats
  if (!equal) return '输出存在差异，保留旧路径'
  if (veto) return veto
  if (after >= before) return '中位耗时没有下降'
  if (after > before * 0.93) return '主样本降幅不足 7%'
  if (wins < 17 || Math.max(...halves) > 0.96) return '跨前后半组的收益不稳定'
  if (p95[1] > p95[0] * 1.07) return 'p95 增幅超过 7%'
  if (second.after > second.before * 0.97 || second.wins < 8) return '独立样本未稳定降低至少 3%'
}
async function landed(first, target, task, setup, size) {
  const origin = { ...initial, [target]: read(join(base, 'src', target + '.js')) }
  const output = { ...origin }
  for (const name of [target, 'page-geometry', 'structure']) output[name] = read('src/' + name + '.js')
  const dir = scratch()
  try {
    const units = await Promise.all([
      instance(dir + '/a', origin, target),
      instance(dir + '/b', output, target),
    ])
    const work = units.map(setup)
    const outputStats = []
    for (const group of [0, 1]) {
      const fn = work.map((w) => w[group])
      assert.deepEqual(await fn[0](), await fn[1]())
      const timed = await pair(fn, 40, size)
      assert.deepEqual(await fn[0](), await fn[1]())
      outputStats.push({ ...timed, speedup: ms(timed.before / timed.after) })
    }
    console.log(JSON.stringify({ first, task, size, outputStats }))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
async function five(first, target, task, sample, setup, variants, size = 1) {
  assert.equal(variants.length, 5)
  if (finalOnly) return landed(first, target, task, setup, size)
  for (const [j, v] of variants.entries()) {
    const id = first + j
    const candidate = v.modify(current[target])
    assert.notEqual(candidate, current[target])
    const saved = replay[id - 101]
    assert.equal(saved.id, id)
    assert.equal(saved.candidate, v.name)
    assert.equal(saved.incumbent, stamp())
    const dir = scratch()
    try {
      const modules = await Promise.all([
        instance(dir + '/a', current, target),
        instance(dir + '/b', { ...current, [target]: candidate }, target),
      ])
      const work = modules.map(setup)
      const hashes = []
      let equal = true
      for (const group of [0, 1]) {
        const [a, b] = await Promise.all(work.map((item) => item[group]()))
        equal = equal && isDeepStrictEqual(a, b)
        if (first === 136) assert.equal(a.length, group ? 80 : 124)
        if (first === 146) assert.deepEqual(a.slice(-2), [999, 1])
        hashes.push(sampleHash(a))
      }
      const stats = await pair(
        work.map((w) => w[0]),
        24,
        size,
      )
      const secondary = await pair(
        work.map((w) => w[1]),
        12,
        size,
      )
      for (const group of [0, 1]) {
        const [a, b] = await Promise.all(work.map((item) => item[group]()))
        equal = equal && isDeepStrictEqual(a, b) && sampleHash(a) === hashes[group]
      }
      const rejection = decision(equal, stats, secondary, v.veto)
      const decisionNow = rejection ? 'reject' : 'keep'
      const row = {
        id,
        task,
        candidate: v.name,
        ...stats,
        unit: 'ms',
        equal,
        decision: decisionNow,
        reason: rejection || '全量输出一致，主样本与独立样本均达到保留条件',
        sample,
        size,
        secondary,
        hashes,
        incumbent: stamp(),
        source: digest(candidate),
      }
      assert.equal(saved.source, row.source)
      assert.deepEqual(saved.hashes, hashes)
      assert.equal(saved.equal, equal)
      results.push(row)
      if (!args.includes('--json'))
        console.log(id, decisionNow, stats.before, stats.after, v.name, row.reason)
      if (saved.decision === 'keep') current[target] = candidate
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
}

const guide = (lang) => readFileSync(join(base, 'sample', 'PaperViz-Guide-' + lang + '.pdf'))
async function texts(lang) {
  const pdf = await getDocument({ data: new Uint8Array(guide(lang)), verbosity: 0 }).promise
  const pages = []
  try {
    for (let i = 1; i <= pdf.numPages; i++) {
      const p = await pdf.getPage(i)
      const { width, height } = p.getViewport({ scale: 1 })
      pages.push({ width, height, items: (await p.getTextContent()).items })
    }
    return pages
  } finally {
    await pdf.loadingTask.destroy()
  }
}
const [english, chinese] = await Promise.all(['en', 'zh'].map(texts))
function grid(cols, rows) {
  const items = []
  for (let i = 0; i < rows; i++)
    for (let j = 0; j < cols; j++) {
      const text =
        cols === 2 ? 'A long sentence on line ' + i + ' of column ' + j + '.' : 'Label ' + i + '.' + j
      items.push({
        str: text,
        width: cols === 2 ? 251 : 35,
        height: 9,
        transform: [9, 0, 0, 9, 22 + (j * 540) / cols, 808 - i * 12],
      })
    }
  return { items, width: 580, height: 840 }
}
const columns = grid(2, 62),
  dense = grid(8, 64)
const pagesA = [...english, columns, dense, dense]
const pagesB = [...chinese, columns, grid(11, 64), { ...columns, items: [...columns.items].reverse() }]
const readLines = (m, page) => m.readingLines(page.items, page.width, page.height)
await five(
  101,
  'structure',
  '页面阅读顺序',
  '英文指南+两栏及密表 / 中文指南+逆序两栏及宽表',
  (m) => [pagesA, pagesB].map((pages) => () => pages.map((page) => readLines(m, page))),
  [
    variant('就地排序本页新建行', edit('[...lines].sort(', 'lines.sort(')),
    variant(
      '单列行跳过横坐标排序',
      edit('=> row.sort((a, b) => a.x - b.x)', '=> row.length > 1 ? row.sort((a, b) => a.x - b.x) : row'),
    ),
    variant(
      '逐行展开并复用横向比较器',
      anchors(
        '  const byPosition =',
        '  const tables =',
        '  const byPosition = []\n  const byX = (a, b) => a.x - b.x\n  for (const row of rows) {\n    if (row.length > 1) row.sort(byX)\n    for (const line of row) byPosition.push(line)\n  }\n',
      ),
    ),
    variant(
      '表格判断在三个短单元后停止',
      anchors(
        '  const tables =',
        '  if (!gutter',
        '  const tables = rows.filter((row) => {\n    if (row.length < 3) return false\n    let count = 0\n    for (const line of row) if (line.text.trim().length < 32 && ++count === 3) return true\n    return false\n  })\n',
      ),
    ),
    variant(
      '单次扫描统计左右栏',
      anchors(
        '  const left = byPosition',
        '  if (left.length',
        '  const left = [], right = []\n  for (const l of byPosition) {\n    if (l.text.length <= 10) continue\n    if (l.end < width * 0.53 && l.x < width * 0.3) left.push(l)\n    if (l.x > width * 0.47 && l.x < width * 0.66) right.push(l)\n  }\n',
      ),
    ),
  ],
  4,
)
await five(
  106,
  'structure',
  '段落与断词',
  '英文指南与表 / 中文指南与倒序行，含跨行上标',
  (m) =>
    [pagesA, pagesB].map((pages) => {
      const lists = pages.map((p) => readLines(m, p))
      lists.push([
        { text: 'cross-corre-', x: 40, y: 20, h: 9, end: 120 },
        { text: '3,4', x: 65, y: 30, h: 5, end: 73 },
        { text: 'lation', x: 40, y: 33, h: 9, end: 65 },
      ])
      return () => lists.map((lines) => m.group(lines, 840))
    }),
  [
    variant(
      '先排除等高上标再检查断词',
      replace(
        ['      mark.h < part.h * 0.8 &&\n', ''],
        ['      /[a-z]{2}-$/i.test', '      mark.h < part.h * 0.8 &&\n      /[a-z]{2}-$/i.test'],
      ),
    ),
    variant(
      '仅在确实换序时复制行表',
      replace(
        ['const ordered = lines.slice()', 'let ordered = lines'],
        [
          '      ordered[i] = part',
          '      if (ordered === lines) ordered = lines.slice()\n      ordered[i] = part',
        ],
      ),
    ),
    variant(
      '可合并时才取上一段引用',
      replace(
        ['    const prev = blocks.at(-1)\n', ''],
        ['      prev.text +=', '      const prev = blocks[blocks.length - 1]\n      prev.text +='],
      ),
    ),
    variant('段尾只取末个字符判定连字符', edit(']$/.test(prev.text)', ']$/.test(prev.text.at(-1))')),
    variant(
      '段落累加改为下标循环',
      edit(
        '  for (const l of ordered) {',
        '  for (let j = 0; j < ordered.length; j++) {\n    const l = ordered[j]',
      ),
    ),
  ],
  6,
)

function operatorList(cols, rows, language) {
  const fnArray = [],
    argsArray = []
  const op = (code, ...args) => {
    fnArray.push(code)
    argsArray.push(args)
  }
  const mixed = language === 'zh'
  op(OPS.beginText)
  op(OPS.setFont, 'F1', 8)
  for (let i = 0; i < rows; i++) {
    if (i === 12) {
      op(OPS.save)
      op(OPS.transform, 1, 0, 0, 1, 0.5, 0)
    }
    if (i === 21) op(OPS.restore)
    for (let j = 0; j < cols; j++) {
      op(OPS.setTextMatrix, 1, 0, 0, 1, 16 + (j * 540) / cols, 805 - i * 11)
      const text = (mixed ? '图表组' : 'Label') + (i * cols + j)
      const glyphs = [...text].map((unicode) => ({ unicode, width: 480 }))
      if (j % 3 === 0) glyphs.push(-2050, { unicode: '1', width: 440 }, { unicode: '7', width: 420 })
      if (j === 1) glyphs.push(-16, { unicode: 'ﬁ', width: 520 })
      op(OPS.showText, glyphs)
    }
  }
  op(OPS.endText)
  const font = { fontMatrix: [0.001] }
  return {
    getOperatorList: async () => ({ fnArray, argsArray }),
    commonObjs: { get: () => font },
    getViewport: () => ({ rawDims: { pageWidth: 580, pageHeight: 840, pageX: 0, pageY: 0 } }),
  }
}
const displays = [operatorList(12, 72, 'en'), operatorList(9, 68, 'zh')]
await five(
  111,
  'page-geometry',
  'PDF 文字绘制指令',
  '864 个拉丁标签含 288 对 TJ 单元 / 612 个中文标签含 204 对 TJ 单元',
  (m) => displays.map((d) => () => m.pageGeometry({ ...d }, OPS)),
  [
    variant(
      '纯可见 ASCII 直接作匹配键',
      anchors(
        'const norm =',
        'const cached =',
        "const norm = (s) => {\n  const text = String(s)\n  return /^[!-~]*$/.test(text) ? text : text.normalize('NFKC').replace(/[\\s\\u00ad\\u200b-\\u200f]/gu, '')\n}\n",
      ),
    ),
    variant(
      '遇到第一个大间隔再分配单元数组',
      replace(
        ['const cells = []', 'let cells'],
        ['          cells.push(', '          cells ??= []\n          cells.push('],
        ['if (cells.length) {', 'if (cells) {'],
      ),
    ),
    variant(
      '构建绘制记录时同步填充原子表',
      replace(
        ['    runs = []', '    runs = [],\n    atoms = []'],
        [
          '        s.x += advance',
          '        const added = runs.at(-1)\n        if (added.cells) for (const cell of added.cells) atoms.push(cell)\n        else atoms.push(added)\n        s.x += advance',
        ],
        ['  const atoms = runs.flatMap((r) => r.cells || r)\n', ''],
      ),
    ),
    variant(
      '单位矩阵直接使用原文字矩阵',
      edit('const m = mul(s.matrix, s.text)', 'const m = s.matrix === I ? s.text : mul(s.matrix, s.text)'),
      '省乘法会改变非标准矩阵和负零处理',
    ),
    variant(
      'TJ 单元共享一次 Unicode 规范化',
      replace(
        [
          '{ text: text.slice(start), start: from',
          '{ text: text.slice(start), key: norm(text.slice(start)), start: from',
        ],
        ['norm(c.text) &&', 'c.key &&'],
        ['key: norm(part.text)', 'key: part.key'],
      ),
    ),
  ],
  3,
)
const geo = await import(pathToFileURL(resolve(base, 'src/page-geometry.js')))
const layouts = await Promise.all(
  displays.map(async (d) => {
    const g = await geo.pageGeometry(d, OPS)
    const blocks = g.atoms.map((r) => ({
      text: r.text,
      x: r.x / g.width,
      y: (r.y - r.size) / g.height,
      bottom: r.y / g.height,
    }))
    return { g, page: { num: 1, blocks } }
  }),
)
await five(
  116,
  'page-geometry',
  '区域定位与段落绑定',
  '1152 个单元格 / 816 个单元格，含字体连字、变换、TJ 数字',
  (m) =>
    layouts.map(
      ({ g, page }) =>
        () =>
          m.bindParagraphs(page, g),
    ),
  [
    variant(
      '单条带按切片复制',
      edit(
        '  const hits = []',
        '  if (start === end) return index.bins.get(start)?.slice() || []\n  const hits = []',
      ),
    ),
    variant(
      '相邻条带用数组合并',
      edit(
        '  const hits = []',
        '  if (end === start + 1) return (index.bins.get(start) || []).concat(index.bins.get(end) || [])\n  const hits = []',
      ),
    ),
    variant(
      '缓存最近一次通用区间并返回副本',
      replace(
        [
          '  const hits = []',
          '  if (index.start === start && index.end === end) return index.hits.slice()\n  const hits = []',
        ],
        [
          '  return hits\n',
          '  index.start = start\n  index.end = end\n  index.hits = hits\n  return hits.slice()\n',
        ],
      ),
    ),
    variant(
      '小条带批量复制，超大条带维持循环',
      edit(
        '    if (bucket) for (const r of bucket) hits.push(r)',
        '    if (bucket?.length <= 128) hits.push(...bucket)\n    else if (bucket) for (const r of bucket) hits.push(r)',
      ),
    ),
    variant(
      '先在原条带中定位首个候选，复杂段落再合并',
      replace(
        [
          'export function nearbyRuns(geometry, top, bottom)',
          'export function nearbyRuns(geometry, top, bottom, first)',
        ],
        [
          '    return geometry.atoms || geometry.runs\n',
          '    return first ? (geometry.atoms || geometry.runs).find(first) : geometry.atoms || geometry.runs\n  if (first) {\n    for (let n = start; n <= end; n++) {\n      const hit = index.bins.get(n)?.find(first)\n      if (hit) return hit\n    }\n    return\n  }\n',
        ],
        ['  const nearby = nearbyRuns(geometry, y - 1, bottom + 2)\n', ''],
        ['  const head = nearby.find(', '  const head = nearbyRuns(geometry, y - 1, bottom + 2, '],
        [
          '  const candidates = nearby.filter(eligible)',
          '  const candidates = nearbyRuns(geometry, y - 1, bottom + 2).filter(eligible)',
        ],
      ),
    ),
  ],
  3,
)

const { createCanvas } = await import('@napi-rs/canvas')
function reflow(m, count, length, other) {
  const canvas = createCanvas(1, 1)
  let measure
  const previous = globalThis.document
  globalThis.document = { createElement: () => canvas }
  try {
    measure = m.typography()
  } finally {
    if (previous) globalThis.document = previous
    else delete globalThis.document
  }
  const geometry = { width: 600, height: 830, runs: [], obstacles: [] }
  const page = { num: 1, blocks: [], translations: [] }
  const bindings = []
  for (let index = 0; index < count; index++) {
    const x = index % 2 ? 310 : 22,
      y = 28 + Math.floor(index / 2) * length * 12
    const block = { text: 'Results from section ' + index }
    const text = other
      ? 'For group ' + index + ', the rate was 17.9% (1.3 mg/L) with a new trial. '
      : '第 ' + index + ' 组的精度为 92.5%，对照见图 3(a)，方法与设置保持一致。'
    page.blocks.push(block)
    page.translations.push(text.repeat(2 + (index % 4)))
    const rows = Array.from({ length }, (_, i) => ({
      x,
      end: x + 250,
      y: y + 12 * i,
      size: 10,
      line: index * 10 + i,
      operator: index * 10 + i,
      key: 'Source',
      supported: true,
      bold: index % 6 === 1,
      italic: index % 5 === 3,
    }))
    geometry.runs.push(...rows)
    bindings.push({ index, block, runs: rows, rows, supported: true })
  }
  const edit = { ...page, translations: page.translations.with(4, 'Different content 图 2.') }
  return () => [page, edit].map((v) => m.typeset(v, geometry, measure, bindings))
}
const plan = (widths) => {
  const build = widths
    ? '  const plain = tokenWidths(value, words, style, measure)\n  const grouped = groups && groups.length < words.length && tokenWidths(value, groups, style, measure)\n  const result = { plain, grouped }'
    : '  const result = { words, groups }'
  return (
    'function tokensFor(value, style, measure, multiple) {\n' +
    '  const cache = multiple && value.length <= 768 && prepared.get(measure)\n' +
    (widths ? "  const key = cache && styleFont(style) + '\\n' + value\n" : '  const key = value\n') +
    '  if (cache && cache.has(key)) return cache.get(key)\n  const words = value.match(tokenPattern) || []\n  const groups = multiple && groupedWords(value, words)\n' +
    build +
    '\n  if (cache) {\n    if (cache.size >= 48) cache.delete(cache.keys().next().value)\n    cache.set(key, result)\n  }\n  return result\n}\n'
  )
}
const planCall = (widths) =>
  (widths
    ? '  const { plain, grouped } = tokensFor(value, style, measure, slots.length > 1)\n'
    : '  const { words, groups } = tokensFor(value, style, measure, slots.length > 1)\n  const plain = tokenWidths(value, words, style, measure)\n  const grouped = groups && groups.length < words.length && tokenWidths(value, groups, style, measure)\n') +
  '  const sentences =\n    preserve && snippets.map((s) => tokenWidths(s, s.match(tokenPattern) || [], style, measure))\n'
function memo(widths) {
  return (source) => {
    if (!source.includes('function tokensFor(')) {
      source = replace(
        ['export function typography()', 'const prepared = new WeakMap()\nexport function typography()'],
        ['  return (text, style) => {', '  function measure(text, style) {'],
        ['      cache.clear()', '      cache.clear()\n      prepared.set(measure, new Map())'],
        [
          '    return width\n  }\n}',
          '    return width\n  }\n  prepared.set(measure, new Map())\n  return measure\n}',
        ],
      )(source)
      source = anchors(
        '  const words = value.match(tokenPattern)',
        '  const clear =',
        planCall(widths),
      )(source)
      return source.replace('function fit(', plan(widths) + 'function fit(')
    }
    source = anchors('function tokensFor(', 'function fit(', plan(widths))(source)
    return anchors('  const { words, groups } = tokensFor', '  const clear =', planCall(widths))(source)
  }
}
await five(
  121,
  'typeset',
  '局部译文更新后重排',
  '18 段中英混排 / 12 段英数，逐次替换一段后完整重排',
  (m) => [reflow(m, 18, 7, false), reflow(m, 12, 9, true)],
  [
    variant(
      '分词时不分配下标元组',
      edit(
        'for (const [n, word] of words.entries()) {',
        'for (let n = 0; n < words.length; n++) {\n    const word = words[n]',
      ),
    ),
    variant(
      '已归一化的词只判首尾空格',
      edit("word !== ' ' && word.trim() === word", "word[0] !== ' ' && word.at(-1) !== ' '"),
    ),
    variant('复用段落分词与科学单位分组，不复用度量', memo(false)),
    variant('按字体与完整文字复用词宽前缀，保持几何重算', memo(true)),
    variant(
      '一次分配两组连续的双精度度量',
      edit(
        '  const widths = new Float64Array(words.length + 1)\n  const limits = new Float64Array(words.length)',
        '  const data = new Float64Array(2 * words.length + 1)\n  const widths = data.subarray(0, words.length + 1)\n  const limits = data.subarray(words.length + 1)',
      ),
    ),
  ],
  2,
)
const pdfName = PDFName.of
async function rewriteFixture(count, stride) {
  const doc = await PDFDocument.create()
  const page = doc.addPage()
  const rows = [],
    runs = [],
    hidden = new Set(),
    partial = new Map()
  for (let i = 0; i < count; i++) {
    const advance = -(123.4562 + (i % 157))
    const run = { operator: i, supported: true, advance }
    runs.push(run)
    if (i % stride !== 0 || stride === 1) hidden.add(i)
    if (i % 5 === 0) {
      run.cells = [{ space: -2048, advance }, { advance: -4000 }]
      partial.set(i, new Set([0]))
      rows.push('[(Text' + i + ') -2048 (92.5)] TJ')
    } else rows.push('(Test ' + i + ') Tj')
  }
  const stream = doc.context.flateStream('BT /F1 12 Tf\n' + rows.join('\n') + '\nET')
  return (m) => () => {
    page.node.set(pdfName('Contents'), stream)
    m.removeInk(page, { runs }, hidden, partial, { embedding: true })
    return page.node.Contents().getContents()
  }
}
const rewrites = await Promise.all([rewriteFixture(900, 1), rewriteFixture(560, 2)])
const splice = (transfer) =>
  anchors(
    'function rewrite(',
    '  // An embedded page',
    'function rewrite(stream, data, replacements, context, embedding) {\n' +
      (transfer.includes('encodeInto') ? '  const encoder=new TextEncoder()\n' : '') +
      '  const shifts = []\n  let length = data.length\n  for (const {start, end, advance, segment} of replacements) {\n    const shift = Number(advance.toFixed(5))\n    const text = segment ? " " + shift + " " : "[" + shift + "] TJ"\n    length += text.length - (end - start)\n    shifts.push(text)\n  }\n  const output = new Uint8Array(length)\n  let from = 0, pos = 0\n  for (let i = 0; i < replacements.length; i++) {\n    const {start, end} = replacements[i]\n    output.set(data.subarray(from, start), pos)\n    pos += start - from\n    const text = shifts[i]\n    ' +
      transfer +
      '\n    from = end\n  }\n  output.set(data.subarray(from),pos)\n',
  )
const direct = 'for (let j = 0; j < text.length; j++) output[pos++] = text.charCodeAt(j)'
await five(
  126,
  'pdf-ink',
  '译文底版内容流',
  '900 条绘制指令全改 / 560 条隔项改，均有 TJ 数字列',
  (m) => rewrites.map((make) => make(m)),
  [
    variant(
      '每条内容流共用编码器',
      replace(
        ['  const pieces = []', '  const encoder = new TextEncoder()\n  const pieces = []'],
        ['new TextEncoder().encode(segment', 'encoder.encode(segment'],
      ),
    ),
    variant(
      '按位移数字复用相同的编码字节',
      replace(
        ['  const pieces = []', '  const encoded = new Map()\n  const pieces = []'],
        [
          /    const bytes = .*?\.encode\(segment[^\n]+/,
          "    const key = segment ? ' ' + shift + ' ' : '[' + shift + '] TJ'\n    if (!encoded.has(key)) encoded.set(key,new TextEncoder().encode(key))\n    const bytes=encoded.get(key)",
        ],
      ),
    ),
    variant(
      '精确分配后 encodeInto 直接写入',
      splice('pos += encoder.encodeInto(text,output.subarray(pos)).written'),
    ),
    variant('仅对数值位移及固定 PDF 操作符写入 ASCII', splice(direct)),
    variant(
      '无文字含义的普通操作数跳过字符串切片',
      edit(
        '    const v = s.slice(from, i)',
        "    const v = c === '(' || c === '<' || c === '/' || i - from <= 2 ? s.slice(from, i) : ''",
      ),
    ),
  ],
  2,
)

async function fontFixture(digits, rows) {
  const doc = await PDFDocument.create()
  const ctx = doc.context
  const first = digits === 2 ? '36' : '0436'
  const mapping = ctx.flateStream(
    '1 begincodespacerange\n<' +
      '0'.repeat(digits) +
      '> <' +
      'F'.repeat(digits) +
      '>\nendcodespacerange\n2 beginbfchar\n<' +
      first +
      '> <2F26>\n<' +
      'a'.repeat(digits) +
      '> <2F00>\nendbfchar',
  )
  const face = ctx.obj({ Type: 'Font', Subtype: digits === 2 ? 'Type3' : 'Type0', Encoding: 'Identity-H' })
  const font = ctx.register(face)
  for (let i = 0; i < 8; i++) {
    const page = doc.addPage()
    page.node.setFontDictionary(pdfName('F1'), font)
    const lines = Array.from(
      { length: rows },
      (_, j) =>
        '0 -12 Td <' +
        Array.from({ length: 40 }, (_, k) =>
          (digits === 2 ? 128 + ((i + j + k) % 124) : 0x1100 + ((k * 7 + j * 13 + i) % 1000)).toString(16),
        ).join('') +
        '> Tj',
    )
    const mark = (code, h) => '/Span<</ActualText <FEFF' + h + '>>> BDC <' + code + '> Tj EMC'
    const raw = [
      'BT /F1 10 Tf',
      ...lines,
      mark(first, '5B50'),
      mark('A'.repeat(digits), '4E00'),
      '<' + 'a'.repeat(digits) + '> Tj',
      'ET',
    ].join('\n')
    page.node.set(pdfName('Contents'), ctx.register(ctx.flateStream(raw)))
  }
  return (m) => () => {
    face.set(pdfName('ToUnicode'), mapping)
    const count = m.mapPrintedHan(doc)
    assert.equal(count, 1)
    return { count, bytes: decodePDFRawStream(face.lookup(pdfName('ToUnicode'))).decode() }
  }
}
const fonts = await Promise.all([fontFixture(4, 60), fontFixture(2, 43)])
function hexKey(method) {
  return (source) => {
    let s = source.replace(/const key = [^\n]+/, 'const key = ' + method)
    return s.replace('codes.get(code.toUpperCase())', 'codes.get(parseInt(code,16))')
  }
}
const decodeKey = (body) => (source) => {
  const s = hexKey('readHex(codes,i,digits)')(source)
  const clean = s.includes('function readHex(')
    ? anchors('function readHex(', 'export function mapPrintedHan', '')(s)
    : s
  return clean.replace('export function mapPrintedHan', body + '\nexport function mapPrintedHan')
}
await five(
  131,
  'print-text',
  '验证打印字体映射',
  '8 页 Type0 共 19200 个普通字形 / 8 页 Type3 共 13760 个普通字形，含证据冲突',
  (m) => fonts.map((make) => make(m)),
  [
    variant(
      '流之间复用 UTF-8 解码器',
      edit(
        'const decode = (stream) => new TextDecoder().decode',
        'const decoder = new TextDecoder()\nconst decode = (stream) => decoder.decode',
      ),
    ),
    variant('十六进制片段改用数字键', hexKey('parseInt(codes.slice(i, i + digits),16)')),
    variant(
      '逐字符解析已验证的大写十六进制码',
      decodeKey(
        'function readHex(s,offset,digits){\n  let value=0\n  for(let k=offset;k<offset+digits;k++) {\n    const c=s.charCodeAt(k)\n    value=value*16+(c<=57?c-48:c-55)\n  }\n  return value\n}',
      ),
    ),
    variant(
      '固定表解码一或二字节十六进制码',
      decodeKey(
        "function readHex(s,offset,digits){\n  let value=0\n  for(let k=offset;k<offset+digits;k++) value=(value<<4)|nibbles[s.charCodeAt(k)]\n  return value\n}\nconst nibbles = new Uint8Array(128)\nfor(const c of '0123456789ABCDEF') nibbles[c.charCodeAt(0)]=parseInt(c,16)",
      ),
    ),
    variant(
      '重复字形检测改用数值稀疏数组',
      replace(
        ['uses.set(font, new Map())', 'uses.set(font, [])'],
        ['const prior = table.get(key)', 'const prior = table[key]'],
        ['table.set(key, value)', 'table[key] = value'],
        ['table.set(key, null)', 'table[key] = null'],
        [/codes\.get\((code\.toUpperCase\(\)|parseInt\(code,16\))\)/, 'codes[$1]'],
      ),
      '字体子集数量与最大码位的乘积可能导致过多稀疏数组开销',
    ),
  ],
  2,
)

current['pdf-links'] = read(join(base, 'src/pdf-links.js'))
async function linkFixture(length, count, preload) {
  const doc = await PDFDocument.create()
  const pages = Array.from({ length: count }, () => doc.addPage())
  const dests = {}
  for (let i = 0; i < count; i++) dests['jump' + i] = [pages[i].ref, 'XYZ', 0, 700 - i, null]
  for (let i = 0; i < length; i++) {
    const dest = 'jump' + (i % count)
    const y = 55 + (i % 45) * 15,
      x = 40 + Math.floor(i / 45) * 90
    const annot = {
      Type: 'Annot',
      Subtype: 'Link',
      Dest: i % 4 ? dest : dests[dest],
      Rect: [x, y, x + 60, y + 12],
    }
    pages[0].node.addAnnot(doc.context.register(doc.context.obj(annot)))
  }
  doc.catalog.set(pdfName('Dests'), doc.context.obj(dests))
  const pdf = await getDocument({ data: await doc.save(), verbosity: 0 }).promise
  for (let i = 1; i <= preload; i++) await pdf.getPage(i)
  const p = await pdf.getPage(1)
  const view = p.getViewport({ scale: 1 })
  const annotations = await p.getAnnotations({ intent: 'display' })
  const filtered = [
    { subtype: 'Link', dest: 'missing', rect: [0, 20, 30, 40] },
    { subtype: 'Link', dest: 'jump2', actions: {}, rect: [0, 0, 10, 12] },
    { subtype: 'Link', dest: 'jump1', url: 'https://example.invalid/', rect: [0, 0, 10, 12] },
  ]
  const page = { pageNumber: 1, getAnnotations: async () => [...annotations, ...filtered] }
  return {
    pdf,
    make: (m) => async () => {
      // Use the real in-process PDF.js transport, without the outer UI page cache.
      const linkData = await m.inspectLinks(
        {
          numPages: count,
          getPageIndex: (r) => pdf.getPageIndex(r),
          getDestination: (s) => pdf.getDestination(s),
          getDestinations: () => pdf.getDestinations(),
          cachedPageNumber: (r) => pdf.cachedPageNumber(r),
        },
        page,
        view,
      )
      assert(linkData.length > 0)
      return linkData
    },
  }
}
const refs = await Promise.all([linkFixture(124, 20, 12), linkFixture(80, 30, 16)])
try {
  await five(
    136,
    'pdf-links',
    '文献内链接解析',
    '124 个内部链接至 20 页 / 80 个至 30 页，另含失效目标、外部和动作链接',
    (m) => refs.map((v) => v.make(m)),
    [
      variant(
        '页内记住有效的命名目标',
        replace(
          ['    const output = []', '    const output = []\n    const names = new Map()'],
          [
            '? await pdf.getDestination(item.dest)',
            '? names.get(item.dest) ?? await pdf.getDestination(item.dest)',
          ],
          [
            '        const page = (',
            '        if (typeof item.dest === "string") names.set(item.dest,dest)\n        const page = (',
          ],
        ),
      ),
      variant(
        '优先查询 PDF.js 已加载页引用',
        edit(
          'await pdf.getPageIndex(dest[0])',
          '(pdf.cachedPageNumber?.(dest[0]) ?? await pdf.getPageIndex(dest[0])+1)-1',
        ),
      ),
      variant('同页对象引用按对象号和代号复用位置', (source) => {
        const lookup = source.includes('cachedPageNumber')
          ? 'pdf.cachedPageNumber?.(ref) ?? await pdf.getPageIndex(ref) + 1'
          : 'await pdf.getPageIndex(ref) + 1'
        return replace(
          ['    const output = []', '    const output = []\n    const pageNumbers=new Map()'],
          [
            /        const page = .+\n/,
            '        const ref=dest[0]\n        const key=Number.isSafeInteger(ref?.num) && Number.isSafeInteger(ref?.gen) ? ref.num + "/" + ref.gen : null\n        const page=Number.isSafeInteger(ref) ? ref+1 : pageNumbers.get(key) ?? ' +
              lookup +
              '\n',
          ],
          ['        const top =', '        if (key) pageNumbers.set(key,page)\n        const top ='],
        )(source)
      }),
      variant(
        '一次获取全文命名目标字典',
        replace(
          ['    const output = []', '    const output = []\n    const all=await pdf.getDestinations()'],
          ['await pdf.getDestination(item.dest)', 'all[item.dest]'],
        ),
        '仅为一页解码整本文献的目标表，可能放大峰值内存',
      ),
      variant(
        '已解析的命名目标直接复用页号与坐标',
        replace(
          ['    const output = []', '    const output = []\n    const positions=new Map()'],
          [
            '      try {\n        const dest',
            '      if (positions.has(item.dest)) {\n        output.push({...box,...positions.get(item.dest)})\n        continue\n      }\n      try {\n        const dest',
          ],
          [
            '        output.push({ ...box, page, topPoint: top })',
            '        if(typeof item.dest==="string") positions.set(item.dest,{page,topPoint:top})\n        output.push({ ...box, page, topPoint: top })',
          ],
        ),
      ),
    ],
    3,
  )
} finally {
  for (const f of refs) await f.pdf.loadingTask.destroy()
}

function labels(m, count, print) {
  const pages = Array.from({ length: count }, (_, i) => ({
    blocks: [{ text: String(i + 1101), x: 0.48, y: 0.94 }],
  }))
  const declared = pages.map((p, i) => 'A' + (print ? i % 200 : i))
  const index = m.pageLabels(pages, declared)
  const inputs = Array.from({ length: 128 }, (_, i) => {
    const k = (i * 599) % count
    return ['#' + (1101 + k), 'A' + k, 'removed', '#A' + (i % 200), '#' + (1101 + k)][i % 5]
  })
  return () => inputs.map((s) => m.destinationFor(s, count, index))
}
const duplicateCheck = 'series.lastIndexOf(label) !== i'
await five(
  141,
  'page-labels',
  'PDF 印刷标签跳转',
  '128 次查询，含数字、缺失和附录冲突；主 960 页重号，副 530 页唯一',
  (m) => [labels(m, 960, true), labels(m, 530, false)],
  [
    variant('从首个命中位置继续向后检查重号', edit(duplicateCheck, 'series.indexOf(label,i+1) !== -1')),
    variant(
      '逐项扫描，同步判断跨序列冲突',
      anchors(
        '    const i = series',
        '  }\n  return found',
        '    if (!series) continue\n    for (let i=0;i<series.length;i++) {\n      if (series[i] !== label) continue\n      if (found && found !== i+1) return null\n      found = i+1\n    }\n',
      ),
    ),
    variant(
      '按标签表对象缓存已查过的标签',
      (source) =>
        source
          .replace(
            'export function destinationFor(',
            'const seenLabels=new WeakMap()\nexport function destinationFor(',
          )
          .replace(
            '  let found = null',
            '  if(!seenLabels.has(index)) seenLabels.set(index,new Map())\n  const hits=seenLabels.get(index)\n  if(hits.has(label))return hits.get(label)\n  let found = null',
          )
          .replace('  return found', '  hits.set(label,found)\n  return found'),
      '任意查询字符串会长期累积，标签数组原地调整还会导致失效',
    ),
    variant(
      '非数字标签跳过已核实的连续数字序列',
      edit(
        '    const i = series',
        '    if (series && series === (index.inferred ? index.labels : index.alternate) && !/^[1-9]\\d*$/.test(label)) continue\n    const i = series',
      ),
    ),
    variant(
      '用连续页脚的起始编号直接定位，再逐字核对',
      edit(
        '    const i = series',
        '    if (series && series === (index.inferred ? index.labels : index.alternate)) {\n      const offset = Number(label) - Number(series[0])\n      if (Number.isSafeInteger(offset) && offset >= 0 && offset < series.length && series[offset] === label) {\n        if (found && found !== offset + 1) return null\n        found = offset + 1\n      }\n      continue\n    }\n    const i = series',
      ),
    ),
  ],
  2,
)

function pointer(m, cols, rows) {
  const view = { width: 600, height: 845 }
  const links = []
  for (let i = 0; i < rows; i++)
    for (let j = 0; j < cols; j++) {
      const left = 20 + 135 * j,
        top = 16 + i * 18
      links.push({ left, top, right: left + 100, bottom: top + 12, page: i * cols + j + 1 })
    }
  // The first annotation still wins on overlap, even after entering the second.
  links.push({ left: 90, top: 16, right: 130, bottom: 28, page: 999 })
  const surface = { getBoundingClientRect: () => ({ x: 0, y: 0, width: 600, height: 845 }) }
  const hit = m.testHit(links, surface, view)
  const events = Array.from({ length: 2048 }, (_, i) => ({
    clientX: (i * 19) % 605,
    clientY: (i * 43) % 850,
  }))
  events.push({ clientX: 128, clientY: 20 }, { clientX: 110, clientY: 20 })
  return () => events.map((e) => hit(e)?.page)
}
const contains = 'x >= l.left && y >= l.top && x <= l.right && y <= l.bottom'
function splitLinks(n) {
  return (source) => {
    if (source.includes('const bandCount ='))
      return source.replace(/const bandCount = \d+/, 'const bandCount = ' + n)
    const lines =
      '  const bandCount = ' +
      n +
      '\n  const bands = links.length >= 32 && links.length <= 4096 ? new Map() : null\n  const band = (y) => Math.floor(y / view.height * bandCount)\n  if (bands) for (const link of links) {\n    for(let k=band(link.top);k<=band(link.bottom);k++) {\n      if(!bands.has(k)) bands.set(k,[])\n      bands.get(k).push(link)\n    }\n  }\n'
    return replace(
      ['  const at = (e) => {', lines + '  const at = (e) => {'],
      [
        /    (return links.find|for \(const l of links\)).+\n/,
        '    const near = bands ? bands.get(band(y)) : links\n    return near?.find((l) => ' +
          contains +
          ')\n',
      ],
    )(source)
  }
}
await five(
  146,
  'pdf-links',
  '页内链接指针命中',
  '2050 个指针坐标，重叠链接优先；主 169 个链接，副 88 个链接',
  (m) => [pointer(m, 4, 42), pointer(m, 3, 29)],
  [
    variant(
      '直接顺序扫描链接',
      edit(
        'return links.find((l) => ' + contains + ')',
        'for (const l of links) if (' + contains + ') return l',
      ),
    ),
    variant(
      '优先复用最近一次命中',
      replace(
        ['  const at = (e) => {', '  let last\n  const at = (e) => {'],
        [
          /    (return links.find|for \(const l of links\)).+\n/,
          '    const inside=l=>' +
            contains +
            '\n    if(last && inside(last))return last\n    return last=links.find(inside)\n',
        ],
      ),
    ),
    ...[32, 16, 64].map((n) => variant(n + ' 个等高区域保留原顺序，限制索引大小', splitLinks(n))),
  ],
  3,
)

if (!finalOnly) {
  assert.equal(results.length, 50)
  if (args.includes('--json')) console.log(JSON.stringify(results, null, 2))
}
