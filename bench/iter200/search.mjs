// node bench/iter200/search.mjs <frozen-source> [--measure | --verify]
// Generate candidates in a throwaway directory. Never modify the baseline.
// Only pass a trusted source tree. The script runs the modules under test.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, cpSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

const require = createRequire(import.meta.url)
assert(process.argv[2], 'Pass the initial source directory')
const base = resolve(process.argv[2])
const replay =
  process.argv.includes('--measure') || process.argv.includes('--verify')
    ? null
    : JSON.parse(readFileSync(new URL('search.json', import.meta.url), 'utf8'))
const workspace = resolve('tmp/iter200/search')
mkdirSync(workspace, { recursive: true })
const files = [
  'bibliography',
  'desk-notes',
  'entry-text',
  'entries',
  'revisit',
  'saved-entries',
  'lexicon',
  'paper-find',
]
const name = (f) => (f === 'paper-find' ? 'src/paper-find.js' : 'desktop/' + f + '.cjs')
const original = Object.fromEntries(files.map((f) => [f, readFileSync(join(base, name(f)), 'utf8')]))
const root = mkdtempSync(join(workspace, 'candidates-'))
const path = join(root, 'library.sqlite')
const best = { ...original }
const digest = (s) => createHash('sha256').update(s).digest('hex').slice(0, 12)
const list = []
const stop = Number(process.argv.find((s) => s.startsWith('--through='))?.split('=')[1] || 50)
const id = (i) => digest('book-' + i).padStart(64, '0')
const markup = [
  '中文检测。A reader recorded a change. '.repeat(22),
  '<p>Find <b>the subject</b>, then trace its source.</p>'.repeat(17),
  ' \n \r\tA A\u00a0 B C 🐾 <i>C</i> '.repeat(30),
  '<div>One &amp; two &lt;three&gt; &quot;four&#39;&nbsp;&amp;lt;</div>'.repeat(11),
  '<p><img src="data:image/png;base64,' + 'aB12'.repeat(2048) + '">Observation 五。</p>',
  '<abc \n>>fi</b> <unfinished &lt;<><> line &lt;raw&gt;\r\n &amp;nbsp;',
  ' <one>&lt; <then> \t   \n  \u2003\u2028\u3000 final strasse ÜÜ é\u0301',
]
function seed() {
  const { Store } = require(join(base, 'desktop/store.cjs'))
  const store = new Store(root)
  try {
    const a = store.db.prepare('INSERT INTO papers VALUES(?,?,?,?,?,?,?)')
    const r = store.db.prepare('INSERT INTO records VALUES(?,?,?,?,?)')
    store.tx(() => {
      for (let i = 0; i < 640; i++) {
        const k = id(i)
        a.run(
          k,
          (i % 7 ? 'Methods' : 'École Evidence') + ' ' + i,
          i % 5 ? 'Smith' : '李 Ü',
          'Results',
          i % 43 === 21 ? 1 : 0,
          JSON.stringify({
            folder: 'f' + (i % 8),
            page: i % 23,
            anchor: '阅读记录 '.repeat(i % 2 ? 120 : 16),
          }),
          i >> 1,
        )
        const size = i === 0 ? 480 : i === 1 ? 90 : i === 2 ? 19 : 2
        for (let j = 0; j < size; j++) {
          const n = i * 100 + j
          const value = {
            title: 'Étude ' + j,
            topic: n % 6 ? '实验设计' : 'A B',
            html: markup[n % 5],
            archived: j % 17 === 1,
            deletedAt: j % 31 === 3 ? 1 : 0,
            updatedAt: Math.floor(j / 2) + 1,
          }
          if (n % 13 === 0) value.linkedPapers = [id(0), id(4)]
          let data = JSON.stringify(value)
          if (n % 39 === 0) data = data.replace(id(0), id(0).slice(0, 8) + '\\u0030' + id(0).slice(9))
          r.run(k, 'note', 'note' + j, data, j >> 1)
        }
        if (i < 3)
          for (let j = 0; j < Math.min(64, size); j++) {
            const messages = [
              { role: 'user', content: 'Evidence ' + j },
              { role: 'assistant', content: 'Answer' },
            ]
            r.run(
              k,
              'chat',
              'chat' + j,
              JSON.stringify({
                messages,
                draft: j % 11 ? '' : 'unshared',
                title: 'Topic',
                archived: j % 8 === 0,
              }),
              j,
            )
          }
        if (i < 72)
          r.run(
            k,
            'history',
            'lens-v1',
            JSON.stringify({
              entries: Array.from({ length: 9 }, (_, j) => ({
                id: 'e' + j,
                time: i * 7 + j,
                text: j ? 'Study data' : 'École',
                answer: '结果 ' + i,
                source: 'A quotation',
                page: j + 1,
                explanation: 'Evidence from the introduction.',
                star: j !== 3,
              })),
            }),
            1,
          )
      }
    })
  } finally {
    store.close()
  }
}
function edit(s, a, b) {
  const next = s.replace(a, () => b)
  assert.notEqual(next, s, 'Missing edit anchor ' + a)
  return next
}
function block(s, a, b, body) {
  const i = s.indexOf(a),
    j = s.indexOf(b, i + 1)
  assert(i >= 0 && j > i, 'Missing range ' + a)
  return s.slice(0, i) + body + s.slice(j)
}
let seq = 0
function load(f, code, tree = best) {
  const dir = join(root, 'v' + seq++)
  mkdirSync(dir)
  for (const m of [
    ...files,
    'slice-text',
    'record-id',
    'composer',
    'chat-recovery',
    'lens',
    'lens-markdown',
  ]) {
    const text = m === f ? code : (tree[m] ?? readFileSync(join(base, name(m)), 'utf8'))
    writeFileSync(join(dir, m + (m === 'paper-find' ? '.mjs' : '.cjs')), text)
  }
  if (f === 'lexicon')
    cpSync(join(base, 'desktop/lexicon-data'), join(dir, 'lexicon-data'), { recursive: true })
  const mod = require(join(dir, f + (f === 'paper-find' ? '.mjs' : '.cjs')))
  const db = new DatabaseSync(path, { readOnly: true })
  return { mod, db }
}
const pct = (data, p = 0.5) => [...data].sort((a, b) => a - b)[Math.ceil(data.length * p) - 1]
const round = (x) => +x.toFixed(6)
async function compare(a, b, count = 16) {
  const samples = [[], []],
    order = [a, b]
  let equal = true,
    wins = 0
  for (let n = -4; n < count; n++) {
    const values = [],
      pair = []
    for (const side of n % 2 ? [1, 0] : [0, 1]) {
      const start = performance.now()
      values[side] = await order[side]()
      const ms = performance.now() - start
      pair[side] = ms
      if (n >= 0) samples[side].push(ms)
    }
    if (n >= 0 && pair[1] < pair[0]) wins++
    if (!isDeepStrictEqual(values[0], values[1])) equal = false
  }
  const [before, after] = samples.map((s) => round(pct(s)))
  const pairs = samples[0].map((v, i) => [round(v), round(samples[1][i])])
  return {
    before,
    after,
    unit: 'ms',
    equal,
    wins,
    count: pairs.length,
    pairs,
    p95: samples.map((s) => round(pct(s, 0.95))),
  }
}
async function group(task, file, fixture, variants) {
  if (list.length >= stop) return
  if (process.argv.includes('--verify')) {
    const now = Object.fromEntries(files.map((f) => [f, readFileSync(name(f), 'utf8')]))
    const a = load(file, original[file], original),
      b = load(file, now[file], now)
    const result = await compare(fixture(a), fixture(b), 101)
    list.push({ task, ...result, ratio: round(result.before / result.after) })
    a.db.close()
    b.db.close()
    assert(result.equal, task)
    return
  }
  const start = best[file]
  let leader = load(file, start)
  let run = fixture(leader)
  let ref = list.findLast((row) => row.decision === 'keep')?.id || 0
  for (const [candidate, apply, risk] of variants) {
    const source = apply(start)
    const current = load(file, source)
    const exec = fixture(current)
    const id = list.length + 1
    const first = await compare(run, exec)
    const test = (r) => r.equal && r.after < r.before * 0.9 && r.wins >= 12
    const verify = !risk && test(first) ? await compare(exec, run) : undefined
    const equal = first.equal && (verify?.equal ?? true)
    const keep = replay
      ? replay[id - 1].decision === 'keep'
      : !!verify && equal && verify.before < verify.after * 0.9 && verify.wins <= 4
    const reason = !equal
      ? { 4: '直接暴露 SQLite 返回的无原型对象，改变了返回结构', 16: '漏掉 Unicode 转义的关联文献标识' }[
          id
        ] || '输出有差异'
      : risk ||
        (keep
          ? '两轮换序配对均提速超过 10%，每轮至少胜出 12 对'
          : verify
            ? '反向复测未稳定胜出'
            : '中位收益或配对胜率不足')
    const result = {
      id,
      task,
      candidate,
      ...first,
      equal,
      decision: keep ? 'keep' : 'reject',
      reason,
      reference: ref,
      control: digest(best[file]),
      variant: digest(source),
    }
    if (replay) {
      assert.equal(result.control, replay[id - 1].control)
      assert.equal(result.variant, replay[id - 1].variant)
      assert.equal(result.equal, replay[id - 1].equal)
      result.reason = '按已记录的选择还原各轮基线'
    }
    if (verify)
      result.confirm = {
        before: verify.after,
        after: verify.before,
        wins: 16 - verify.wins,
        pairs: verify.pairs.map(([x, y]) => [y, x]),
      }
    list.push(result)
    console.error(id, task, candidate, first.before, first.after, result.decision, reason)
    if (keep) {
      leader.db.close()
      leader = current
      run = exec
      ref = id
      best[file] = source
    } else current.db.close()
  }
  leader.db.close()
}
async function experiment() {
  // Each group tries full alternative implementations, retaining the best for the next group.
  const sizes = [0, 4, 80, 160, 260, 639]
  const hits = sizes.map((n) => Array.from({ length: n }, (_, i) => id(i)))
  await group(
    '目录匹配',
    'bibliography',
    ({ mod, db }) => {
      const list = mod(db)
      return () => hits.map((xs, i) => list(['缺失', 'école', '李', 'Results', 'Ü', 'unknown'][i], xs))
    },
    [
      ...[0, 2, 8].map((n) => [
        'SQL 与集合扫描分界 ' + (n ? '1/' + n : '全 SQL'),
        (s) => edit(s, 'matches.length * 4', 'matches.length * ' + n),
      ]),
      [
        '按行直接反序列化元数据',
        (s) =>
          edit(s, '({ ...r, metadata: JSON.parse(r.metadata) })', '(r.metadata=JSON.parse(r.metadata),r)'),
      ],
      [
        '稀疏命中先跳过 SQL 中空的 ID 集合',
        (s) =>
          edit(
            edit(
              s,
              '  const count =',
              `  const titles=db.prepare("SELECT * FROM papers WHERE pv_title_contains(coalesce(title,'')||' '||coalesce(author,'')||' '||coalesce(subtitle,''),?) ORDER BY updated DESC,rowid")
  const count =`,
            ),
            '    return sparse.all',
            '    if (!matches.length) return titles.all(term).map(item)\n    return sparse.all',
          ),
      ],
    ],
  )
  const udf =
    "  db.function('pv_note_at', { directOnly: true }, (record, q) => Number(!!match(read(record), termFor(q))))"
  const terms = [' A  B ', '设计', 'Étude 301', 'MISSING', '变动']
  await group(
    '便笺命中文献',
    'desk-notes',
    ({ mod, db }) => {
      const refresh = mod.workerNotes(db)
      const stmt = db.prepare(mod.matchingNotes(db))
      return () =>
        terms.map((q) => {
          refresh()
          return stmt.all(q)
        })
    },
    [
      [
        '保留最近一次检索词与折叠结果',
        (s) =>
          edit(
            s,
            udf,
            `  let previous, term
  db.function('pv_note_at', { directOnly: true }, (record, q) => {
    if (q.length > 1024) return Number(!!match(read(record), termFor(q)))
    if (q !== previous) {
      previous = q
      term = termFor(q)
    }
    return Number(!!match(read(record), term))
  })`,
          ),
      ],
      [
        '用确定性 SQL 函数只折叠一次',
        (s) =>
          edit(
            edit(
              s,
              udf,
              `  db.function('pv_note_term', { directOnly: true, deterministic: true }, termFor)
  db.function('pv_note_at', { directOnly: true }, (record, term) => Number(!!match(read(record), term)))`,
            ),
            'pv_note_at(rowid,?)',
            'pv_note_at(rowid,pv_note_term(?))',
          ),
      ],
      [
        '按文献遇到首条命中即停',
        (s) =>
          edit(
            s,
            "SELECT DISTINCT paper FROM records WHERE kind='note' AND pv_note_at(rowid,?)",
            "SELECT id AS paper FROM papers WHERE EXISTS (SELECT 1 FROM records WHERE paper=papers.id AND kind='note' AND pv_note_at(rowid,?)) ORDER BY id",
          ),
        '脱离父记录的旧便笺和排序存在兼容风险',
      ],
      [
        '单次读取缓存，空便笺存哨兵',
        (s) =>
          edit(
            edit(
              s,
              'if (notes.has(record)) return notes.get(record)',
              'const cached=notes.get(record)\n    if(cached!==undefined) return cached',
            ),
            'notes.set(record, note)',
            'notes.set(record,note || null)',
          ),
      ],
      [
        '只返回布尔结果，避免为每个命中分配对象',
        (s) =>
          edit(
            s,
            udf,
            `  db.function('pv_note_at',{directOnly:true},(record,q)=>{
    const row=read(record), term=termFor(q)
    return Number(!!row && !!term && (row.body.includes(term)||row.topic.includes(term)||row.title.includes(term)))
  })`,
          ),
      ],
    ],
  )
  const strip = String.raw`.replace(/\s+/g, ' ')`
  const compact = String.raw`.replace(/\s{2,}|[^\S ]/g, ' ')`
  const collapse = (s) => edit(s, strip, compact)
  const entities = (s) =>
    edit(
      s,
      '  return text(html)',
      '  const source = text(html)\n  if (!source.includes("&")) return source.replace(/<[^>]*>/g, " ").replace(/\\s+/g, " ").trim()\n  return source',
    )
  await group(
    '便笺正文清理',
    'entry-text',
    ({ mod }) => {
      const inputs = Array.from({ length: 512 }, (_, i) => markup[i % markup.length])
      return () => inputs.map(mod.cleanText)
    },
    [
      ['仅替换连续空白及非普通空格', collapse],
      ['实体缺席时绕过解码', entities],
      [
        '单次正则处理标签、实体与空白',
        (s) =>
          block(
            s,
            '  return text(html)',
            '\n}\nfunction entryText',
            String.raw`  const dict={'&nbsp;':' ','&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&#39;':"'"}
  return text(html).replace(/<[^>]*>|&(?:nbsp|amp|lt|gt|quot|#39);/g,x=>x[0]==='<'?' ':dict[x]).replace(/\s{2,}|[^\S ]/g,' ').trim()`,
          ),
      ],
      [
        '跳过无标签或无实体的阶段并收缩空白',
        (s) =>
          block(
            s,
            '  return text(html)',
            '\n}\nfunction entryText',
            String.raw`  let source = text(html)
  if (source.includes('<')) source = source.replace(/<[^>]*>/g,' ')
  if (source.includes('&')) source = source.replace(/&(?:nbsp|amp|lt|gt|quot|#39);/g,
    x=>({'&nbsp;':' ','&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&#39;':"'"})[x])
  return source.replace(/\s{2,}|[^\S ]/g,' ').trim()`,
          ),
      ],
      [
        '用字符串定位标签边界',
        (s) =>
          edit(
            collapse(s),
            "  return text(html)\n    .replace(/<[^>]*>/g, ' ')",
            `  let out='', from=0
  const source=text(html)
  for(let i=source.indexOf('<');i>=0;i=source.indexOf('<',from)){
    const end=source.indexOf('>',i)
    if(end<0)break
    out+=source.slice(from,i)+' '
    from=end+1
  }
  return (out+source.slice(from))`,
          ),
        '大量标签产生中间字符串，内存成本未验证',
      ],
    ],
  )
  const paperWhere = '  const query = db.prepare(`SELECT r.rowid,r.*,p.title as ownerTitle FROM records r'
  const linkedSql = (condition) => (s) =>
    edit(
      s,
      paperWhere,
      `  if (scope === 'paper' && kind === 'note') {
    where.push("(r.paper=? OR ${condition})")
    params.push(paper,paper)
  }
${paperWhere}`,
    )
  await group(
    '本篇关联便笺',
    'entries',
    ({ mod, db }) =>
      () =>
        [0, 4, 5].map((k, i) =>
          mod.history(db, {
            kind: 'note',
            paper: id(k),
            scope: 'paper',
            q: i === 1 ? 'find' : '',
            includeHome: i === 1,
          }),
        ),
    [
      ['SQL 只取正文中含文献 ID 的记录', linkedSql('instr(r.value,?)>0'), '可能漏掉已转义的文献标识'],
      [
        'SQL 先核对 ID 并保留 Unicode 转义',
        linkedSql("instr(r.value,?)>0 OR instr(r.value,char(92)||'u')>0"),
        '损坏的无关记录可能被跳过',
      ],
      [
        '在 JS 解码之前排除未关联的便笺',
        (s) =>
          edit(
            s,
            '    const row = decode(db, r)',
            String.raw`    if (kind==='note' && scope==='paper' && r.paper!==paper && !r.value.includes(paper) && !r.value.includes('\\u')) continue
    const row = decode(db, r)`,
          ),
        '损坏的无关记录可能被跳过',
      ],
      [
        '校验后用 SQLite 二进制子串筛选，不排除转义和异常行',
        linkedSql(
          "instr(cast(r.value AS BLOB),cast(? AS BLOB))>0 OR instr(r.value,char(92)||'u')>0 OR NOT json_valid(r.value)",
        ),
      ],
      [
        '只读取本篇、存在关联字段和需原样处理的异常记录',
        (s) =>
          edit(
            s,
            paperWhere,
            `  // Only a remote note with linkedPapers can belong to this paper.
  // Resolve actual members in JS as before, including escaped identities.
  if (scope === 'paper' && kind === 'note') {
    where.push("(r.paper=? OR NOT json_valid(r.value) OR json_type(r.value,'$.linkedPapers') IS NOT NULL)")
    params.push(paper)
  }
${paperWhere}`,
          ),
      ],
    ],
  )
  const selectHead = 'WHERE paper=? AND kind=? ORDER BY updated DESC,rowid DESC`,'
  const opening = (s) => s.indexOf('function opening(')
  const deferLimit = (n) => (s) => {
    // A deferred main-thread open visits at most six rows. Keep at least
    // 25 headers to distinguish the eager directory from a partial window.
    const p = opening(s)
    return (
      s.slice(0, p) +
      edit(
        edit(
          s.slice(p),
          selectHead,
          'WHERE paper=? AND kind=? ORDER BY updated DESC,rowid DESC${defer ? " LIMIT ' + n + '" : ""}`,',
        ),
        '  const selected = preferred && head.find((x) => x.id === preferred)',
        `  let selected = preferred && head.find((x) => x.id === preferred)
  if (defer && head.length === ${n} && !selected && validKey(preferred))
    selected = db.prepare('SELECT id,octet_length(value) bytes FROM records WHERE paper=? AND kind=? AND id=?').get(paper,kind,preferred)`,
      )
    )
  }
  const reuse = (s) =>
    edit(
      edit(
        s,
        '  let scanned = 0',
        `  const single = db.prepare('SELECT rowid,* FROM records WHERE paper=? AND kind=? AND id=?')
  let scanned = 0`,
      ),
      '    const row = entries(db, paper, kind, id)',
      `    if (!validKey(id)) throw Error('Invalid record id')
    const item = single.get(paper,kind,id)
    const row = item && decode(db,item)`,
    )
  await group(
    '重开便笺窗口',
    'entries',
    ({ mod, db }) =>
      () => [
        mod.opening(db, id(0), 'note', 'note11', () => null),
        mod.opening(db, id(0), 'note', null, () => null),
        mod.opening(db, id(0), 'note', 'missing', () => null),
        mod.opening(db, id(1), 'note', 'note73', () => null),
        mod.opening(db, id(2), 'note', 'note4', () => null),
      ],
    [
      ['复用依次打开便笺的单行查询', reuse],
      [
        '由 SQL 优先排入上次打开的便笺',
        (s) =>
          block(
            s,
            '  const selected = preferred',
            '  const replaced = replacements(db)',
            `  const candidates = head
`,
          )
            .replace(selectHead, 'WHERE paper=? AND kind=? ORDER BY (id=?) DESC,updated DESC,rowid DESC`,')
            .replace(
              '.all(paper, kind)\n  if (head.length',
              '.all(paper, kind, preferred || null)\n  if (head.length',
            ),
        '外部传入的异常键可能改变表头排序',
      ],
      ['主线程只取刚好能判定大目录的 25 条表头', deferLimit(25)],
      ['主线程只取 64 条表头，单查缺席的上次选择', deferLimit(64)],
      ['限定 25 条表头并复用单行查询', (s) => reuse(deferLimit(25)(s))],
    ],
  )
  const atPreview = '    const item = preview(r.kind, row)'
  const earlyRank = `    // Stable ordering keeps the earlier encounter on a timestamp tie.
    if (r.kind === 'note' && note.length === 2 &&
        (Number.isSafeInteger(row.updatedAt) ? row.updatedAt : 0) <= note[1].at) continue
`
  const sortBlock = '    list.push(item)'
  const replaceSort = (s) =>
    block(
      s,
      sortBlock,
      '  }\n  if (shared)',
      `    const ahead = (a,b)=>Number(!!a.resume)-Number(!!b.resume)||a.at-b.at
    if (!list.length || ahead(item,list[0])>0) list.unshift(item)
    else if (list.length === 1 || ahead(item,list[1])>0) list[1]=item
    if(list.length>2) list.pop()
`,
    )
  const skipLower = (s) => edit(s, atPreview, earlyRank + atPreview)
  const rankSQL = (s) =>
    edit(
      s,
      "WHERE paper=? AND kind IN ('chat','note')",
      "WHERE paper=? AND kind IN ('chat','note') ORDER BY updated DESC,id",
    )
  await group(
    '回顾最近笔记',
    'revisit',
    ({ mod, db }) =>
      () =>
        [0, 1, 2, 3].map((k) => mod.revisit(db, { paper: id(k) })),
    [
      ['直接插入前两项', replaceSort],
      ['达到两项后省去更早笔记的摘要', skipLower],
      ['跳过旧摘要并手动维护两项排名', (s) => replaceSort(skipLower(s))],
      [
        '先按记录时间降序读取再跳过旧摘要',
        (s) => rankSQL(skipLower(s)),
        '记录时间与正文更新时间不一致时可能改变并列顺序',
      ],
      [
        '已知标题有效的笔记只在入选后提取摘要',
        (s) =>
          edit(
            edit(
              edit(
                edit(s, 'function preview(kind, row)', 'function preview(kind, row, defer = false)'),
                '    const excerpt = snippet(cleanText(row.html))',
                `    // A title alone qualifies a note for the recap. Delay cleaning large
    // bodies until the two newest visible notes have been selected.
    if (defer && title) return { kind, owner, id, at, title, excerpt: () => snippet(cleanText(row.html)) }
    const excerpt = snippet(cleanText(row.html))`,
              ),
              atPreview,
              '    const item = preview(r.kind, row, true)',
            ),
            '  return { chat, note: note.slice(0, 2) }',
            `  const visible = note.slice(0, 2)
  for (const item of visible) if (typeof item.excerpt === 'function') item.excerpt = item.excerpt()
  return { chat, note: visible }`,
          ),
      ],
    ],
  )
  const fallback = (s) =>
    block(
      s,
      '    if (i >= offset',
      '\n}\nfunction exportSaved',
      `    // Keep the first page as the fallback until the requested row exists.
    if (i === offset) items.length = 0
    if (items.length < limit) items.push(row)
  })
  return { q, items, offset: offset >= meta.count ? 0 : offset, ...meta }`,
    )
  const chunks = (n) => (s) =>
    edit(
      edit(
        edit(s, '  let count = 0', "  let count = 0, chunk = ''"),
        "    digest.update(JSON.stringify(row)).update('\\n')",
        `    chunk += JSON.stringify(row) + '\\n'
    if (chunk.length >= ${n}) {
      digest.update(chunk)
      chunk = ''
    }`,
      ),
      '  return { count, version:',
      '  if (chunk) digest.update(chunk)\n  return { count, version:',
    )
  await group(
    '收藏过期页回退',
    'saved-entries',
    ({ mod, db }) =>
      () => [
        mod.savedPage(db, { q: 'École', offset: 80 }),
        mod.savedPage(db, { q: 'missing', offset: 40 }),
        mod.savedPage(db, { offset: 40 }),
      ],
    [
      ['复用一个结果数组，命中目标页才清空', fallback],
      [
        '分配独立首页数组，避免越界重查',
        (s) =>
          edit(
            edit(
              edit(s, '  const items = []', '  const items = [], first=[]'),
              '    if (i >= offset',
              '    if(offset && i<limit) first.push(row)\n    if (i >= offset',
            ),
            'if (offset && !items.length) return savedPage(db, { q })',
            'if(offset && !items.length)return {q,items:first,offset:0,...meta}',
          ),
        '同时持有两页完整词条，超出原有一页预算',
      ],
      [
        '合并每行的两个摘要输入',
        (s) =>
          edit(
            s,
            "digest.update(JSON.stringify(row)).update('\\n')",
            "digest.update(JSON.stringify(row)+'\\n')",
          ),
      ],
      ...[4096, 16384].map((n) => [
        '单页回退并按 ' + n + ' 字符合并版本摘要输入',
        (s) => chunks(n)(fallback(s)),
      ]),
    ],
  )
  const ascii = (s) =>
    edit(
      s,
      '  const clean = raw',
      `  if (raw.length <= 140 && /^[a-z]+$/i.test(raw)) return raw
  const clean = raw`,
    )
  const direct = (s) => edit(s, 'const index = async ()', 'const index = ()')
  const select = (s) =>
    edit(
      s,
      '  const candidates = new Set([base, plain])',
      `  const candidates = /^[a-z]+$/.test(base) ? [base] : new Set([base, plain])`,
    )
  const cachedSources = (s) =>
    edit(
      edit(
        s,
        'async function lookup(text)',
        `const labels = Array.from({ length: 1 << sources.length }, (_, mask) =>
  sources.filter((_, n) => mask & (1 << n)).join(' · '),
)
async function lookup(text)`,
      ),
      "const source = sources.filter((_, n) => mask & (1 << n)).join(' · ')",
      'const source = labels[mask & (labels.length - 1)]',
    )
  await group(
    '词典热查',
    'lexicon',
    ({ mod }) => {
      const words = [
        'study',
        'studies',
        'study',
        'Study',
        'studying',
        'STUDY',
        '(study)',
        ' Ｓｔｕｄｙ ',
        'stu-\ndy',
        'study.',
        'study’s',
        'examine',
      ]
      return async () => {
        const output = []
        for (let i = 0; i < 600; i++) output.push(await mod.lookup(words[i % words.length]))
        return output
      }
    },
    [
      ['常规英文字直接通过规范化', ascii],
      ['复用加载清单的原始 Promise', direct],
      ['按词典来源位掩码预先组合署名', cachedSources],
      ['单个英文字免建去重集合', select],
      [
        '仅复用来自词典的精确词头和释义，限制 32 项',
        (s) =>
          edit(
            edit(
              edit(
                ascii(s),
                'async function lookup(text)',
                `// Never retain raw selections or misses. Only canonical dictionary
// spellings are reused, and each reader gets its own meanings array.
const headwords = new Map()
async function lookup(text)`,
              ),
              '  const base = selected.toLowerCase()',
              `  const known = headwords.get(selected)
  if (known) return { ...known, meanings: known.meanings.slice() }
  const base = selected.toLowerCase()`,
            ),
            '    return { head, phonetic, source, meanings:',
            `    if (selected === head && !form) {
      if (headwords.size >= 32) headwords.delete(headwords.keys().next().value)
      headwords.set(head, { head, phonetic, source, meanings })
    }
    return { head, phonetic, source, meanings:`,
          ),
      ],
    ],
  )
  const pages = Array.from({ length: 480 }, (_, i) => ({
    num: i + 1,
    body: ('研究记录 #' + i + '. We compare the Result of 2022. 模型检验与算例数据。🌿 ² ⾃ K ſ. ').repeat(
      26,
    ),
  }))
  function scan(mod, query, input = pages) {
    const iter = mod.paperMatcher(query)(input)
    let step
    do {
      step = iter.next()
    } while (!step.done)
    return step.value
  }
  const exact = (literal) => (s) =>
    edit(
      edit(
        s,
        '  const single =',
        `  const literal = ${literal}
  const single =`,
      ),
      '        } else if (fixed) {',
      `        } else if (literal) {
          let at = body.indexOf(query)
          while (at >= 0) {
            add(at, at + query.length)
            at = body.indexOf(query, at + query.length)
          }
        } else if (fixed) {`,
    )
  const digits = exact(String.raw`/^\d+$/.test(query)`)
  const neutral = exact(String.raw`pattern === query && /^[0-9\u3400-\u9fff]+$/u.test(query)`)
  const plain = (s) =>
    edit(
      s,
      "  const expression = new RegExp(pattern, 'giu')",
      String.raw`  const ascii = /^[\x00-\x7f]+$/.test(query) && !/[ks]/i.test(query)
  const expression = new RegExp(pattern, ascii ? 'gi' : 'giu')`,
    )
  const empty = (s) =>
    edit(
      edit(
        s,
        '  const cache = new WeakMap()',
        `  const empty = new Uint32Array(0)
  const cache = new WeakMap()`,
      ),
      'positions = offsets.slice(0, size)',
      'positions = size ? offsets.slice(0, size) : empty',
    )
  await group(
    '文内混合检索',
    'paper-find',
    ({ mod }) =>
      () =>
        ['2022', '2024', '模型', '检验', 'compare', 'none', '自', 'k', 'S', '202'].map((q) => scan(mod, q)),
    [
      ['纯数字按字面直接定位', digits],
      ['纯数字与无部首映射的汉字按字面定位', neutral],
      ['对无特殊折叠的 ASCII 选择非 Unicode 正则', plain],
      ['空页共用一个零长度偏移数组', empty],
      ['混合定位结合空页复用', (s) => empty(plain(neutral(s)))],
    ],
  )
  const jump = (threshold, binary) => (s) =>
    edit(
      edit(
        s,
        'export function resultSlice',
        `const orderedGroups = new WeakMap()
export function resultSlice`,
      ),
      '  for (const { page, positions, first } of results.groups.values()) {',
      `  let groups = orderedGroups.get(results)
  if (!groups) {
    groups = Array.from(results.groups.values())
    ${threshold ? 'if (groups.length >= ' + threshold + ') ' : ''}orderedGroups.set(results, groups)
  }
  ${
    binary
      ? `let left = 0, right = groups.length
  while (left < right) {
    const middle = (left + right) >>> 1
    if (groups[middle].first <= from) left = middle + 1
    else right = middle
  }
  let row = Math.max(0, left - 1)`
      : `let row = 0
  while (row + 1 < groups.length && groups[row + 1].first <= from) row++`
  }
  for (; row < groups.length; row++) {
    const { page, positions, first } = groups[row]`,
    )
  const pageSeek = jump(0, true)
  const eager = (s) =>
    edit(
      pageSeek(s),
      '    return { groups, total }',
      `    const result = { groups, total }
    orderedGroups.set(result, Array.from(groups.values()))
    return result`,
    )
  await group(
    '长文结果翻页',
    'paper-find',
    ({ mod }) => {
      const long = scan(mod, '模型'),
        short = scan(mod, '模型', pages.slice(0, 32))
      return () =>
        Array.from({ length: 180 }, (_, i) => {
          const rows = i % 5 ? long : short
          return mod.resultSlice(rows, (i * 71) % rows.total, i % 3 ? 1 : 24)
        })
    },
    [
      [
        '直接跳过起点以前的组',
        (s) =>
          edit(
            s,
            '    if (first >= from + limit) break',
            `    if (first >= from + limit) break
    if (first + positions.length / 2 <= from) continue`,
          ),
      ],
      ['保留有序页表后线性找页', jump(0, false)],
      ['按页首序号二分查找', pageSeek],
      ['只为至少 64 页的结果保留页表', jump(64, true)],
      ['搜索结束前主动建立页表', eager, '为未打开的结果预先分配页表'],
    ],
  )
}
try {
  seed()
  await experiment()
  console.log(JSON.stringify(list, null, 2))
} finally {
  rmSync(root, { recursive: true, force: true })
}
