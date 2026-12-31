// Run on the pre-iteration checkout. Each edit executes the complete module.
// Only a fresh exploration (--measure) selects winners based on this machine.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

const base = process.argv[2]
assert(base, 'Pass the source directory immediately before round 1')
const measure = process.argv.includes('--measure')
const read = (p) => readFileSync(p, 'utf8')
const saved =
  measure || process.argv.includes('--production')
    ? null
    : JSON.parse(read(new URL('translation.json', import.meta.url)))
const root = 'tmp/iter200/translation'
mkdirSync(root, { recursive: true })
const dir = mkdtempSync(resolve(root, 'modules-'))
process.on('exit', () => rmSync(dir, { force: true, recursive: true }))
const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16)
const source = {}
const jobs = 'translation-jobs.js',
  session = 'translation-session.js',
  plan = 'translator.js',
  store = 'translation.cjs'
const path = (name) => join(base, name.endsWith('cjs') ? 'desktop' : 'src', name)
for (const name of [
  jobs,
  session,
  plan,
  store,
  'translation-integrity.js',
  'translation-queue.js',
  'translation-envelope.js',
  'translation-service.js',
  'record-id.cjs',
]) {
  source[name] = read(path(name))
  writeFileSync(join(dir, name), source[name])
}
writeFileSync(join(dir, 'package.json'), '{"type":"module"}')
const results = []
const range = (n, fn) => Array.from({ length: n }, (_, i) => fn(i))
const pct = (a, p = 0.5) => a.toSorted((a, b) => a - b)[Math.ceil(a.length * p) - 1]
const rounded = (x) => Number(x.toFixed(6))
function change(...pairs) {
  return (s) => {
    for (const [from, to] of pairs) {
      const before = s
      s = s.replace(from, () => to)
      assert(s !== before, String(from))
    }
    return s
  }
}
const edit = (a, b) => change([a, b])
let sink
function measurePair(control, contender, size) {
  let count = 1
  const sample = (fn) => {
    const start = performance.now()
    for (let i = 0; i < count; i++) sink = fn()
    return (performance.now() - start) / count
  }
  for (let i = 0; i < 4; i++) {
    sample(contender.run)
    sample(control.run)
  }
  while (count < 2048 && sample(control.run) * count < 2) count *= 2
  const a = [],
    b = []
  for (let i = 0; i < size; i++) {
    if (i % 2) b.push(sample(contender.run))
    a.push(sample(control.run))
    if (!(i % 2)) b.push(sample(contender.run))
  }
  const before = pct(a),
    after = pct(b),
    wins = a.filter((v, i) => v > b[i]).length
  return { a, b, count, wins, before, after }
}
const production = process.argv.includes('--production')
async function race(name, task, setup, candidates) {
  const initial = source[name]
  async function build(code) {
    const file = join(dir, hash(code) + '-' + name)
    writeFileSync(file, code + (name === plan ? '\nexport { formulaPieces, repeatedImprints }' : ''))
    return setup(await import(pathToFileURL(file)))
  }
  const control = await build(initial)
  const reference = control.check()
  if (production) {
    const baseline = read(path(name))
    const updated = read(join(name.endsWith('cjs') ? 'desktop' : 'src', name))
    const start = initial === baseline ? control : await build(baseline)
    const installed = await build(updated)
    if (start !== control) assert.deepStrictEqual(start.check(), reference)
    assert.deepStrictEqual(installed.check(), reference)
    const { a, b, count, wins, before, after } = measurePair(start, installed, 51)
    const record = {
      task,
      control: hash(baseline),
      variant: hash(updated),
      samples: a.length,
      count,
      wins,
      before: rounded(before),
      after: rounded(after),
      beforeP95: rounded(pct(a, 0.95)),
      afterP95: rounded(pct(b, 0.95)),
      ratio: rounded(before / after),
    }
    results.push(record)
    console.log(task, record.ratio, record.wins)
    start.close?.()
    installed.close?.()
    return
  }
  const options = []
  for (const [candidate, transform, veto] of candidates) {
    const code = transform(initial)
    const contender = await build(code)
    assert.deepStrictEqual(contender.check(), reference, candidate)
    const { a, b, count, wins, before, after } = measurePair(control, contender, 15)
    const id = 151 + results.length,
      row = {
        id,
        task,
        candidate,
        before: rounded(before),
        after: rounded(after),
        unit: 'ms',
        equal: true,
        p95: [rounded(pct(a, 0.95)), rounded(pct(b, 0.95))],
        count,
        wins,
        control: hash(initial),
        variant: hash(code),
        pairs: a.map((v, i) => [rounded(v), rounded(b[i])]),
      }
    const eligible = !veto && wins >= 12 && after < before * 0.92
    options.push({ row, code, eligible, veto })
    results.push(row)
    contender.close?.()
  }
  control.close?.()
  const best = saved
    ? options.find((o) => saved[o.row.id - 151].decision === 'keep')
    : options
        .filter((o) => o.eligible)
        .sort((a, b) => a.row.after / a.row.before - b.row.after / b.row.before)[0]
  for (const option of options) {
    const { row, code, veto, eligible } = option
    if (best === option) {
      source[name] = code
      writeFileSync(join(dir, name), code)
    }
    row.decision = best === option ? 'keep' : 'reject'
    row.reason =
      best === option
        ? '组内稳定收益最高'
        : veto || (!eligible ? '未同时达到稳定性与收益门槛' : '同组另有更快实现')
    if (saved) assert.equal(row.variant, saved[row.id - 151].variant)
    console.log(row.id, task, row.candidate, (row.before / row.after).toFixed(2), row.wins, row.decision)
  }
  writeFileSync(
    join(root, measure ? 'measured.json' : 'replay.json'),
    JSON.stringify(results, null, 2) + '\n',
  )
}

const pages = range(320, (i) => ({
  num: i + 1,
  width: 620,
  height: 840,
  ...(i % 17 === 2 && { ocrVersion: 'v1', ocrActive: true }),
  blocks: range(24, (j) => ({
    x: 0.12,
    y: 0.11 + j * 0.03,
    bottom: 0.13 + j * 0.03,
    width: 0.66,
    text: 'Section ' + i + ' sample ' + j + ' discusses controls, measurements and safeguards.',
  })),
}))
const original = await import(pathToFileURL(join(dir, jobs)))
const { all, indexed } = original.translationView()(pages, 'zh')
const edge = [null, pages[3], undefined, { num: 5, blocks: [] }, pages[2]]
const shape = (v) => [v.all, v.indexed, v.all.map((b) => v.blocks.get(b.key))]
const viewLoop = (opening, insert, end) =>
  edit(
    /    const all = pages\.flatMap\(\(p\) => \{[\s\S]+?    \}\)/,
    '    ' +
      opening +
      '\n    for (const p of pages) {\n      if (!p?.blocks?.length) continue\n      let entry = groups.get(p)\n      if (!entry || entry.target !== target) {\n        entry = { target, group: pageBlocks(p, target) }\n        groups.set(p, entry)\n      }\n      indexed.set(p.num, entry.group)\n      ' +
      insert +
      '\n    }' +
      end,
  )
await race(
  jobs,
  '索引更新后汇总译段',
  (m) => {
    const view = m.translationView()
    const windows = range(10, (i) => pages.map((p, j) => (j < (i + 1) * 32 ? p : null)))
    let n = 0
    return {
      run: () => view(windows[n++ % 10], 'zh'),
      check: () => [shape(view(edge, 'zh')), shape(view(edge, 'en')), shape(view(pages, 'zh'))],
    }
  },
  [
    ['逐段追加', viewLoop('const all = []', 'for (const b of entry.group) all.push(b)', '')],
    [
      '逐页追加',
      viewLoop(
        'const all = []',
        'if (entry.group.length < 8192) all.push(...entry.group)\n      else for (const b of entry.group) all.push(b)',
        '',
      ),
    ],
    [
      '收集非空页后合并',
      viewLoop(
        'const chunks = []',
        'chunks.push(entry.group)',
        '\n    const all = chunks.length < 8192 ? [].concat(...chunks) : chunks.flat()',
      ),
    ],
    [
      '先计算总长再写入',
      viewLoop(
        'let i = 0\n    const all = new Array(pages.reduce((n,p)=>n+(p?.blocks?.length||0),0))',
        'for (const b of entry.group) all[i++] = b',
        '',
      ),
    ],
    [
      '非空页降一维',
      viewLoop('const chunks = []', 'chunks.push(entry.group)', '\n    const all = chunks.flat()'),
    ],
  ],
)
const prefix = [
  '  return p.blocks.map',
  "  const prefix = target + '-' + p.num + '-'\n  return p.blocks.map",
]
const keyed = ["key: target + '-' + p.num + '-' + i", 'key: prefix + i']
const ocr = ['...(p.ocrVersion && { ocrVersion: p.ocrVersion, ocrActive: p.ocrActive }),', '...ocr,']
const layer = [
  '  return p.blocks.map',
  '  const ocr = p.ocrVersion && { ocrVersion: p.ocrVersion, ocrActive: p.ocrActive }\n  return p.blocks.map',
]
const direct = [
  '  return p.blocks.map',
  '  if (!p.ocrVersion) return p.blocks.map((block,i)=>({...block,page:p.num,pageWidth:p.width,pageHeight:p.height,key:prefix+i}))\n  return p.blocks.map',
]
await race(
  jobs,
  '冷建全文翻译任务',
  (m) => ({
    run: () => m.translationBlocks(pages, 'zh'),
    check: () => [m.translationBlocks(edge, 'en'), m.translationBlocks(pages, 'zh')],
  }),
  [
    ['每页共用键前缀', change(prefix, keyed)],
    ['每页共用识字层信息', change(layer, ocr)],
    ['分离原生文字页与识字页', change(prefix, keyed, direct)],
    ['键前缀与识字层合并', change(prefix, keyed, layer, ocr)],
    [
      '非空页数组直接合并',
      change(prefix, keyed, direct, [
        '  return pages.flatMap((p) => (p?.blocks?.length ? pageBlocks(p, target) : []))',
        '  const chunks = []\n  for (const p of pages) if (p?.blocks?.length) chunks.push(pageBlocks(p, target))\n  return chunks.length < 8192 ? [].concat(...chunks) : chunks.flat()',
      ]),
    ],
  ],
)
const split = "const [, page, i] = key.split('-')"
const pos = "const start = key.indexOf('-') + 1, end = key.indexOf('-', start)\n        "
const str = pos + 'const page = key.slice(start,end), i = key.slice(end+1)'
const simplePos =
  "const end = key.indexOf('-',3)\n        const page = key.slice(3,end), i = key.slice(end+1)"
const parseKey =
  "let page = 0, i = 0\n        for (let j = key.indexOf('-') + 1; j < key.length; j++) {\n          if (key[j] === '-') { page = i; i = 0 }\n          else i = i * 10 + key.charCodeAt(j) - 48\n        }"
await race(
  jobs,
  '高亮原段反查',
  (m) => {
    const { blocks } = m.translationView()(pages, 'zh')
    const keys = all
      .filter((_, i) => i % 4 === 2)
      .map((b) => b.key)
      .concat(['zh-1-00', 'en-4-1', 'zh-09-1', 'zh-5--', null, 0, '', 'zh-2-3-4', 'zh-1-1'])
    const run = () => keys.map((k) => blocks.get(k))
    return { run, check: run }
  },
  [
    ['双分隔符切片', edit(split, str)],
    ['按目标语言前缀切片', edit(split, simplePos)],
    ['正则提取坐标', edit(split, 'const [, page, i] = /^[^-]+-([0-9]+)-([0-9]+)$/.exec(key) || []')],
    ['十进制逐位解析', edit(split, parseKey)],
    [
      '第二分隔符与整数扫描',
      edit(split, pos + 'const page = parseInt(key.slice(start), 10), i = parseInt(key.slice(end+1),10)'),
    ],
  ],
)

const high = Object.fromEntries(
  all.filter((_, i) => i % 4 === 0).map((b, i) => [b.key, i % 3 === 0 ? true : 'linked']),
)
const marks = all
  .filter((_, i) => i % 7 === 0)
  .map((b) => ({ translationKey: b.key, source: b.text, ocrActive: b.ocrActive }))
const full = 'for (const [key, value] of Object.entries(high)) if (value === true) active[key] = true'
const copyHigh = (stmt) => edit(full, stmt)
await race(
  session,
  '译文高亮与标注合并',
  (m) => {
    const { blocks } = original.translationView()(pages, 'zh')
    const run = () => m.translationHighlights(high, marks, blocks)
    return {
      run,
      check: () => [
        run(),
        m.translationHighlights(
          Object.assign(Object.create({ inherited: true }), { 'zh-1-0': true }),
          [{ translationKey: 'zh-1-3', source: 'older' }],
          blocks,
        ),
      ],
    }
  },
  [
    [
      '只遍历键',
      copyHigh('for (const key of Object.keys(high)) if (high[key] === true) active[key] = true'),
    ],
    [
      '按值过滤后再写',
      copyHigh('for (const key of Object.keys(high).filter(k=>high[k]===true)) active[key]=true'),
    ],
    [
      '逐键确认自有属性',
      copyHigh(
        'for (const key in high) if (Object.hasOwn(high,key) && high[key] === true) active[key] = true',
      ),
    ],
    [
      '稀疏布尔值优先',
      copyHigh('for (const key in high) if (high[key]===true && Object.hasOwn(high,key)) active[key]=true'),
    ],
    ['键数组回调写入', copyHigh('Object.keys(high).forEach(key=>{if(high[key]===true) active[key]=true})')],
  ],
)
const visit = 'for (const [page, blocks] of indexed) {'
const closeLoop = '    }\n    // An edition'
const asCallback = [
  [visit, 'indexed.forEach((blocks,page)=>{'],
  [closeLoop, '    })\n    // An edition'],
]
const cacheMap = ['const cache = new Map()', 'const cache = []']
const getCache = ['let view = cache.get(page)', 'let view = cache[page]']
const putCache = ['cache.set(page, view)', 'cache[page] = view']
const marked = [
  'for (const view of cache.values()) if (view.high)',
  'for (const view of cache.values()) if (view?.high)',
]
const copyPages = ['    const pages = new Map()', '    const pages = new Map(latest)']
const savePages = ['  let previous = {}', '  let latest\n  let previous = {}']
const updatePages = [
  '        cache.set(page, view)\n      }\n      pages.set(page, view.values)',
  '        cache.set(page, view)\n        pages.set(page, view.values)\n      }',
]
const pushPages = ['    return { count, pages', '    latest = pages\n    return { count, pages']
const views = range(32, (i) => ({ [i + 1]: { ['zh-' + (i + 1) + '-0']: { text: '译文 ' + i } } }))
await race(
  session,
  '译文到达后的分页投影',
  (m) => {
    const project = m.editionProjection(indexed)
    let n = 0
    const run = () => project(views[n++ % views.length])
    return {
      run,
      check: () => {
        const check = m.editionProjection(indexed)
        const one = check(views[0]),
          two = check(views[1])
        const marked = check({ 1: { 'zh-1-1': { high: true } } }),
          unmarked = check({})
        assert.equal(one.pages.get(4), two.pages.get(4))
        return [one, two, marked, unmarked]
      },
    }
  },
  [
    ['直接遍历页映射', change(...asCallback)],
    ['数组定位页缓存', change(cacheMap, getCache, putCache, marked), '稀疏或乱序页会改变遍历代价及顺序'],
    ['只覆盖变更页', change(savePages, copyPages, updatePages, pushPages)],
    ['映射回调更新变更页', change(...asCallback, savePages, copyPages, updatePages, pushPages)],
    [
      '提前展开页条目',
      change(
        ['  const cache = new Map()', '  const cache = new Map()\n  const entries = [...indexed]'],
        [visit, 'for (const [page, blocks] of entries) {'],
      ),
      '不能假设调用者永远不追加页',
    ],
  ],
)
const locate = 'const i = group.findIndex((b) => b.key === block?.key)'
const hint = "const ordinal = Number(block?.key?.slice(block.key.lastIndexOf('-')+1))"
const fallback = 'group.findIndex((b) => b.key === block?.key)'
const near = (src) => edit(locate, src)
const dense = range(8, (i) => ({
  ...pages[i],
  blocks: range(136, (j) => ({ ...pages[i].blocks[j % 24], text: 'Table cell ' + j })),
}))
const cells = original.translationView()(dense, 'en')
await race(
  session,
  '相邻译段定位',
  (m) => {
    const run = () => cells.all.map((b) => m.adjacentPassage(cells.indexed, dense, b.page, b, 1)?.key)
    const sparse = [cells.all[26], cells.all[29], cells.all[130]]
    return {
      run,
      check: () => [
        run(),
        ...sparse.map((b) => m.adjacentPassage(new Map([[1, sparse]]), dense, 1, { ...b }, -1)),
        m.adjacentPassage(indexed, pages, 1, null, 1, 0.2),
      ],
    }
  },
  [
    ['对象定位与键回退', near('const at = group.indexOf(block)\n    const i = at >= 0 ? at : ' + fallback)],
    [
      '序号提示并复核键',
      near(hint + '\n    const i = group[ordinal]?.key === block?.key && block ? ordinal : ' + fallback),
    ],
    [
      '手动扫描段键',
      near(
        'let i = 0\n    while (i < group.length && group[i].key !== block?.key) i++\n    if (i === group.length) i = -1',
      ),
    ],
    ['直接匹配对象或键', near('const i = group.findIndex(b=>b===block || b.key===block?.key)')],
    [
      '按页前缀长度读序号',
      near(
        'const ordinal = Number(block?.key?.slice(String(page).length+4))\n    const i = group[ordinal]?.key === block?.key && block ? ordinal : ' +
          fallback,
      ),
    ],
  ],
)
const current = ['  let groups = [],', '  let current\n  let groups = [],']
const curTail = [/groups\.at\(-1\)/g, 'current']
const assign = ['      groups.push([])', '      current = []\n      groups.push(current)']
const guard = ['!groups.length ||', '!current ||']
const pageTest = ['current[0].page !== block.page', 'currentPage !== block.page']
const remember = ['let current\n', 'let current, currentPage\n']
const setPage = ['      current = []', '      currentPage = block.page\n      current = []']
const planRun = [...all, ...cells.all]
await race(
  plan,
  '跨页模型请求分段',
  (m) => ({
    run: () => m.segments(planRun, 640),
    check: () => [m.segments(planRun, 640), m.segments(planRun, 5000), m.segments([], 1)],
  }),
  [
    ['下标访问末组', edit(/groups\.at\(-1\)/g, 'groups[groups.length - 1]')],
    ['保存当前分组引用', change(current, curTail, assign, guard)],
    ['缓存当前页码', change(current, curTail, assign, guard, remember, pageTest, setPage)],
    [
      '逐段取一次末组',
      change(
        [
          '    const size = block.text.length',
          '    let last = groups.at(-1)\n    const size = block.text.length',
        ],
        [/groups\.at\(-1\)\./g, 'last.'],
        ['groups.at(-1)[0]', 'last[0]'],
        ['      groups.push([])', '      last = []\n      groups.push(last)'],
      ),
    ],
    [
      '倒计可用字符',
      change(
        current,
        curTail,
        assign,
        guard,
        ['length + size > maxChars', 'size > length'],
        ['      length = 0\n    }\n    current.push', '      length = maxChars\n    }\n    current.push'],
        ['length += size', 'length -= size'],
      ),
    ],
  ],
)

const fixed = 'const fixed = new Set(items.filter((b) => verbatim(b.text)))'
const formulas = all.map((b, i) => ({
  ...b,
  text: i % 4 === 0 ? b.text : ['x = y + z', 'α', 'at', 'it', '10.7', 'Section A', 'R', '42', '+ x'][i % 9],
}))
const memo = (condition) =>
  edit(
    fixed,
    'const fixed = new Set()\n  const known = new Map()\n  for (const b of items) {\n    const text = b.text\n    let keep = known.get(text)\n    if (keep === undefined) {\n      keep = verbatim(text)\n      if (' +
      condition +
      ') known.set(text,keep)\n    }\n    if (keep) fixed.add(b)\n  }',
  )
await race(
  plan,
  '表格与公式保护',
  (m) => ({
    run: () => m.formulaPieces(formulas),
    check: () => [m.formulaPieces(formulas), m.formulaPieces(all)],
  }),
  [
    [
      '直接向集合写入',
      edit(fixed, 'const fixed = new Set()\n  for (const b of items) if (verbatim(b.text)) fixed.add(b)'),
    ],
    ['仅复用短标签', memo('text.length <= 16 && known.size < 256')],
    ['复用公式判定', memo('keep && known.size < 512')],
    ['文档内复用相同文字', memo('true'), '唯一长段过多时占用无界'],
    [
      '无公式锚点提前返回',
      edit(
        '  for (const b of items) {\n    if (b.ocrActive',
        '  if (!anchors.size) return fixed\n  for (const b of items) {\n    if (b.ocrActive',
      ),
    ],
  ],
)
const band = '      const { x, y, bottom, pageWidth, pageHeight, text } = b'
const quick = [band, '      if (b.bottom > 0.07 && b.y < 0.925) return false\n' + band]
const numeric = [
  '[x, y, bottom, pageWidth, pageHeight].every(Number.isFinite)',
  'Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(bottom) && Number.isFinite(pageWidth) && Number.isFinite(pageHeight)',
]
const pageGroup = [
  '    if (!pages.has(b.page)) pages.set(b.page, [])\n    pages.get(b.page).push(b)',
  '    let row = pages.get(b.page)\n    if (!row) pages.set(b.page, row = [])\n    row.push(b)',
]
const cited = all.map((b, i) =>
  i % 24 === 0
    ? {
        ...b,
        y: 0.024,
        bottom: 0.04,
        ocrVersion: undefined,
        ocrActive: false,
        text: 'Journal of Open Results',
      }
    : b,
)
const plain = cited.map(({ ocrVersion, ocrActive, ...b }) => b)
await race(
  plan,
  '重复刊头筛查',
  (m) => ({
    run: () => m.repeatedImprints(all),
    check: () => [m.repeatedImprints(all), m.repeatedImprints(cited), m.repeatedImprints(plain, () => 90)],
  }),
  [
    ['先排除正文', change(quick)],
    ['逐字段确认坐标', change(numeric)],
    ['每段只查一次页', change(pageGroup)],
    ['先筛正文再查坐标并简化分组', change(quick, numeric, pageGroup)],
    [
      '全文没有边栏时跳过分组',
      edit(
        '  const pages = new Map()',
        '  if (!items.some(b => b.bottom <= 0.07 || b.y >= 0.925)) return new Map()\n  const pages = new Map()',
      ),
    ],
  ],
)

const loadLayout = 'pages.set(page, row && JSON.parse(row.layout))'
const lastPage = (size, scope, method) =>
  change(
    ['function bindSources', 'const layouts = new WeakMap()\nfunction bindSources'],
    [
      loadLayout,
      'let last = layouts.get(db)\n      if (row && (' +
        scope +
        ')) pages.set(page, last.parsed)\n      else {\n        const parsed = row && JSON.parse(row.layout)\n        pages.set(page, parsed)\n        if (row && row.layout.length <= ' +
        size +
        ') layouts.set(db, { paper, page, raw: row.layout, parsed: ' +
        method +
        ' })\n      }',
    ],
  )
const same = 'last?.paper === paper && last.page === page && last.raw === row.layout'
const collapsed =
  '{ blocks: parsed.blocks.map(b=>({text:b.text})),ocrVersion:parsed.ocrVersion,ocrActive:parsed.ocrActive }'
const paper = 'b'.repeat(64)
await race(
  store,
  '同页译文增量写入',
  (m) => {
    const db = new DatabaseSync(':memory:')
    db.exec(
      'CREATE TABLE papers(id TEXT PRIMARY KEY,deleted INTEGER);CREATE TABLE pages(paper TEXT,num INTEGER,layout TEXT,PRIMARY KEY(paper,num));CREATE TABLE records(paper TEXT,kind TEXT,id TEXT,value TEXT,updated INTEGER)',
    )
    db.prepare('INSERT INTO papers VALUES(?,0)').run(paper)
    const source = {
      blocks: range(128, (i) => ({
        ...all[i],
        lines: range(6, (j) => ({ x: 0, y: j * 0.01, width: 0.45, text: 'Source line ' + i + ' / ' + j })),
      })),
    }
    const insert = db.prepare('INSERT OR REPLACE INTO pages VALUES(?,1,?)')
    const original = JSON.stringify(source)
    insert.run(paper, original)
    db.prepare("INSERT INTO records VALUES(?,'tr','all',?,0)").run(
      paper,
      JSON.stringify({ stamp: '0', items: {}, sources: {} }),
    )
    const store = {
      db,
      tx: (fn) => {
        db.exec('BEGIN')
        try {
          const r = fn()
          db.exec('COMMIT')
          return r
        } catch (e) {
          db.exec('ROLLBACK')
          throw e
        }
      },
    }
    let n = 0
    const run = () => {
      const key = 'zh-1-' + (n % 128)
      const result = m.change(store, {
        paper,
        expected: String(n),
        stamp: String(n + 1),
        value: JSON.stringify({
          items: { [key]: '译文 ' + n },
          sources: { [key]: source.blocks[n % 128].text },
        }),
      })
      n++
      return result
    }
    return {
      run,
      check: () => {
        run()
        run()
        insert.run(paper, JSON.stringify({ ...source, ocrVersion: 'changed' }))
        assert.throws(run, /Source changed/)
        insert.run(paper, original)
        run()
        return db.prepare('SELECT value FROM records').get().value
      },
      close: () => db.close(),
    }
  },
  [
    [
      '按键遍历来源',
      edit(
        'for (const [id, source] of Object.entries(delta.sources)) {',
        'for (const id of Object.keys(delta.sources)) {\n    const source = delta.sources[id]',
      ),
    ],
    ['小页保留最近一次解析', lastPage(65536, same, 'parsed')],
    ['保留最近一页必要字段', lastPage(262144, same, collapsed), '稀疏、历史页可能没有完整的 blocks 数组'],
    ['相同数据库与原始页复用', lastPage(262144, same, 'parsed')],
    ['扩展单页容量至 1 Mi 字符', lastPage(1048576, same, 'parsed'), '与较小容量方案相比占用上限过高'],
  ],
)
if (production) {
  assert.equal(results.length, 10)
  writeFileSync(join(root, 'production.json'), JSON.stringify(results, null, 2) + '\n')
  process.exit(0)
}
assert.equal(results.length, 50)
for (const name of [jobs, session, plan, store]) writeFileSync(join(root, name), source[name])
