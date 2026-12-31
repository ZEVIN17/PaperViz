// Offline experiment, run from the repository root. Trial modules are built
// under a private temporary directory. The source tree is never patched here.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

const [root = 'tmp/iter200/base', only] = process.argv.slice(2)
const verify = process.env.PV_EVIDENCE_COMPARE === '1'
if (only) assert([51, 56, 61, 66, 71, 76, 81, 86, 91, 96].includes(+only))
const work = 'tmp/iter200/evidence'
mkdirSync(work, { recursive: true })
const files = ['selection-pages', 'chat-context', 'vision-index', 'table-evidence', 'research'].map(
  (v) => 'src/' + v + '.js',
)
files.push('desktop/selection-parts.cjs', 'desktop/connect/compare.cjs')
const baseline = Object.fromEntries(files.map((f) => [f, readFileSync(join(root, f), 'utf8')]))
const temp = mkdtempSync(join(work, 'trial-'))
const selected = { ...baseline },
  trials = []
const list = (n, fn) => Array.from({ length: n }, (_, i) => fn(i))
const digest = (x) => createHash('sha256').update(x).digest('hex').slice(0, 16)
const json = (x) => JSON.stringify(x, (_, v) => (v instanceof Map ? [...v] : v instanceof Set ? [...v] : v))
function materialize(dir, source) {
  for (const sub of ['src', 'desktop/connect']) mkdirSync(join(dir, sub), { recursive: true })
  for (const file of files) writeFileSync(join(dir, file), source[file])
}
let serial = 0
async function variant(file, source) {
  const dir = join(temp, String(++serial))
  materialize(dir, { ...selected, [file]: source })
  return import(pathToFileURL(resolve(dir, file)))
}
function section(src, start, end, replacement) {
  const i = src.indexOf(start)
  const j = end ? src.indexOf(end, i + start.length) : src.length
  assert(i >= 0 && j > i, 'Missing span ' + start + ' ... ' + end)
  return src.slice(0, i) + replacement + '\n' + src.slice(j)
}
const q = (rows, p) => rows.slice().sort((a, b) => a - b)[Math.ceil(rows.length * p) - 1]
const samples = verify ? 101 : 19
function compare(a, b, run, repeat, round) {
  const x = [],
    y = []
  let wins = 0
  for (let i = -16; i < samples; i++) {
    const times = []
    for (const side of (round + i) % 2 ? [0, 1] : [1, 0]) {
      const lib = side ? b : a
      const t = performance.now()
      for (let j = 0; j < repeat; j++) run(lib)
      times[side] = (performance.now() - t) / repeat
    }
    if (i < 0) continue
    x.push(times[0])
    y.push(times[1])
    if (times[1] < times[0]) wins++
  }
  const before = q(x, 0.5),
    after = q(y, 0.5)
  return { before, after, beforeP95: q(x, 0.95), afterP95: q(y, 0.95), wins }
}
const pass = (r) => r.after <= r.before * 0.9 && r.wins >= 14
async function group(start, task, file, run, repeat, variants, check = run) {
  if (only && +only !== start) return
  let best = await variant(file, selected[file]),
    incumbent = 'initial'
  const original = best
  const initial = check(best)
  const hash = digest(json(initial))
  if (verify) {
    const current = await import(pathToFileURL(resolve(file)))
    const output = check(current)
    assert.deepEqual(output, initial)
    assert.equal(digest(json(output)), hash)
    const row = compare(original, current, run, repeat, start)
    trials.push({ task, output: hash, samples, repeat, ...row, ratio: row.before / row.after })
    return
  }
  const seen = new Set([selected[file]])
  const attempts = variants(selected[file])
  assert.equal(attempts.length, 5)
  for (const [i, [name, source, risk]] of attempts.entries()) {
    const id = start + i
    assert(!seen.has(source), 'duplicate ' + id)
    seen.add(source)
    const candidate = await variant(file, source)
    const out = check(candidate)
    const equal = digest(json(out)) === hash
    if (equal) assert.deepEqual(out, initial)
    const r = compare(best, candidate, run, repeat, id)
    const confirmation = equal && pass(r) && !risk ? compare(best, candidate, run, repeat, id + 1) : null
    const keep = confirmation && pass(confirmation)
    const reason = !equal
      ? 'output mismatch'
      : risk ||
        (!pass(r)
          ? r.after > r.before * 0.9
            ? 'median saving below 10%'
            : 'fewer than 14 of 19 pairs faster'
          : !keep
            ? 'confirmation below gate'
            : 'both paired runs passed')
    trials.push({
      id,
      task,
      candidate: name,
      incumbent,
      ...r,
      unit: 'ms',
      equal,
      decision: keep ? 'keep' : 'reject',
      reason,
      samples,
      repeat,
      output: hash,
      source: digest(source),
      confirmation,
    })
    if (keep) {
      best = candidate
      incumbent = id
      selected[file] = source
    }
    console.error(
      id,
      name,
      r.before.toFixed(4),
      r.after.toFixed(4),
      r.wins,
      keep ? 'keep' : 'reject',
      reason,
    )
  }
  if (incumbent !== 'initial') {
    const result = compare(original, best, run, repeat, start)
    trials.at(-1).groupResult = { ...result, incumbent }
    console.error('Retained', task, incumbent, 'p50 ratio', result.before / result.after)
  }
}

const [selection, chat, vision, table, research, , pair] = files
const rects = list(48, (i) => ({
  page: 1 + (i % 4),
  sourcePages: i % 2 ? [2, 4, 1, 4] : undefined,
  rects: list([1, 5, 16, 64, 256, 1024][i % 6], (j) => ({
    page: 1 + (Math.floor(j / (2 + (i % 50))) % 18),
  })),
}))
const spanSets = list(32, (i) =>
  list([2, 5, 16, 64, 192, 512][i % 6], (j) => ({
    page: 1 + Math.floor(j / (10 + i)),
    text: ['  ', 'αβ ', '文献', '🙂', 'results ', ' \n '][j % 6],
  })),
)
const turns = list(128, (i) => ({
  messages: list(60, (j) => ({
    role: j % 2 ? 'assistant' : 'user',
    content: j % 7 === 0 ? '' : 'Text ' + i + ' ' + j,
    partial: (j + i) % 9 === 0,
    compare: (i + j) % 11 === 0 ? {} : null,
    scope: (j + i) % 23 === 0 ? 'compare' : 'page',
  })),
}))
const answers = list(96, (i) => ({
  role: i % 5 ? 'assistant' : 'user',
  scope: ['related', 'whole', 'readable', 'selection', 'page', 'compare'][i % 6],
  page: 2,
  sourcePages: i % 6 === 2 ? list(360, (j) => j + 1) : [1, 2, 3, 4, 1, -1],
  evidence: i % 6 === 3 ? { page: 2, rects: rects[i % rects.length].rects } : undefined,
  content: (
    'Measured 12.5% on the evaluation data. 说明见附录。' + (i % 4 ? '[p. 2] [p. 3] [p. 999]' : '')
  ).repeat(2 + (i % 9)),
}))
const scopes = list(5, (s) =>
  list(160, (i) =>
    s === 3 && i % 7 === 0
      ? null
      : { body: s > 1 && i % 9 === 0 ? ' ' : ('Abstract text ' + i + ' ').repeat(34) },
  ),
)
const scoped = (lib) =>
  scopes.map((pages, i) =>
    lib.textScope(pages, ['readable', 'whole', 'whole', 'readable', 'readable'][i], 4),
  )
const fixtures = list(90, (p) => ({
  num: p + 1,
  blocks: list(32, (i) => ({
    x: i % 2 ? 0.12 : 0.51,
    y: i / 36,
    bottom: i / 36 + 0.02,
    text:
      i === 0
        ? 'Figure ' + (p + 1) + ': Method.'
        : i === 1
          ? 'Table ' + (p + 1) + ': Data'
          : i % 5 === 0
            ? 'Figures 3, 4, 5 and Tables 6 and 7. See [' + (p + 1) + ', 4].'
            : 'The baseline compared ' +
              (p + i) +
              ' trained samples on the held-out task after pre-training.',
  })),
}))
const lines = list(220, (i) => ({
  x: i % 2 ? 0.08 : 0.52,
  w: i % 13 ? 0.29 : 0.59,
  y: i / 250,
  bottom: i / 250 + 0.011,
  text:
    i % 13 === 0
      ? 'Discussion of the plotted data with an additional example.'
      : i % 41 === 0
        ? '(a) group'
        : i % 31 === 0
          ? 'Figure 3: baseline'
          : 'value ' + i,
}))
const frames = list(96, (i) => ({
  x: i % 2 ? 0.08 : 0.52,
  y: i / 112,
  bottom: i / 112 + 0.019,
  kind: ['table', 'eq', 'fig', 'fig'][i % 4],
}))
const grids = list(8, (i) => {
  const groups = i % 4 === 0 ? 2 : 1
  const n = 5 + i * 4
  const blocks = list(groups, (g) => [
    { text: 'Table ' + (g + 1) + ': Data', x: 0.05 + g * 0.5, y: 0.03, bottom: 0.04 },
    ...list(n, (j) =>
      list(6, (k) => ({
        x: 0.05 + g * 0.5 + k * (i % 3 === 1 ? 0.12 : 0.064),
        text: j
          ? k
            ? (j + k / 10).toFixed(2)
            : 'Model ' + String.fromCharCode(65 + (j % 26))
          : k
            ? 'Metric' + k
            : 'Method',
        y: 0.063 + j * 0.02,
        bottom: 0.074 + j * 0.02,
      })),
    ).flat(),
  ]).flat()
  return { num: i + 1, blocks, body: blocks.map((b) => b.text).join('\n') }
})
const drafts = [
  'Which baseline model reported the best performance?',
  '微调模型的方法与训练样本有哪些局限？',
  'Show the evaluation scores after pre-training.',
]
const edits = drafts.flatMap((q) => list(q.length, (i) => q.slice(0, i + 1)))
const questions = fixtures.map(({ num, blocks }) => ({
  num,
  body: blocks.map((b) => b.text).join('\n') + '\n' + drafts[num % 3],
}))
const db = new DatabaseSync(':memory:')
db.exec(
  'CREATE TABLE pages(paper TEXT,num INTEGER,body TEXT,PRIMARY KEY(paper,num)); CREATE TABLE papers(id TEXT PRIMARY KEY,title TEXT,deleted INTEGER);',
)
const paper = 'a'.repeat(64),
  other = 'b'.repeat(64)
for (const id of [paper, other]) {
  db.prepare('INSERT INTO papers VALUES (?,?,0)').run(id, 'paper-' + id[0])
  const add = db.prepare('INSERT INTO pages VALUES (?,?,?)')
  for (let i = 1; i <= 32; i++) add.run(id, i, ('原文 statement ' + i + ' ; ').repeat(160))
}
const pairs = list(96, (i) => ({
  paper,
  page: (i % 31) + 1,
  compare: {
    paper: other,
    page: (i % 35) + 1,
    text: i % 7 ? '…statement ' + ((i % 35) + 1) + ' …' : 'missing',
  },
}))
try {
  await group(
    51,
    'selection pages',
    selection,
    (lib) => rects.map((s) => lib.selectionPages(s, 20)),
    8,
    (src) => {
      const options = [
        ['stream ordered Set', 'const seen=new Set()', 'seen.add(p)', '[...seen]'],
        [
          'stream with adjacent duplicate guard',
          'const seen=new Set();let last',
          'if(last!==p){seen.add(p);last=p}',
          '[...seen]',
        ],
        [
          'small-array membership',
          'const seen=[]',
          'if(!seen.includes(p))seen.push(p)',
          'seen',
          'quadratic for unbounded page sets',
        ],
        [
          'sparse membership map',
          'const known=Object.create(null),seen=[]',
          'if(!known[p]){seen.push(p);known[p]=true}',
          'seen',
        ],
        ['coalesce before validating', 'const seen=new Set();let last', 'seen.add(p)', '[...seen]'],
      ]
      return options.map(([name, init, push, result, risk], i) => [
        name,
        section(
          src,
          '  const rects =',
          '\n}\n\nexport function multiPageText',
          `
    ${init}
    function include(p){
      ${i === 4 ? 'if(p===last)return;last=p' : ''}
      if(Number.isSafeInteger(p)&&p>0&&p<=total){${push}}
    }
    for(const p of pages) include(p)
    if(Array.isArray(s?.rects)&&!s.image) for(const r of s.rects) include(r?.page)
    return ${result}`,
        ),
        risk,
      ])
    },
    (lib) =>
      [
        ...rects,
        { page: -1, sourcePages: [-1, null, 1, 5, 2, 1], rects: [null, { page: 3 }] },
        { page: 1, noSource: true },
        { page: 3, image: 'x', rects: [{ page: 4 }] },
      ].map((s) => lib.selectionPages(s, 20)),
  )

  await group(
    56,
    'selection text',
    selection,
    (lib) => spanSets.map((s) => lib.selectedText(s)),
    12,
    (src) => {
      const original = src.slice(src.indexOf('  const chunks'), src.indexOf('\n  let text ='))
      const fast = original
        .replace('chunks.at(-1)?.page', 'chunks[chunks.length-1]?.page')
        .replace('chunks.at(-1).parts', 'chunks[chunks.length-1].parts')
      const options = [
        ['indexed last group', fast],
        [
          'hold current group',
          `const chunks=[];let current
       for(const {page,text} of spans){
         if(current?.page!==page){current={page,parts:[]};chunks.push(current)}
         current.parts.push(text)
       }`,
        ],
        [
          'concatenate per page',
          `const chunks=[]
       for(const {page,text} of spans){
         if(chunks.at(-1)?.page!==page)chunks.push({page,parts:''})
         chunks.at(-1).parts+=text??''
       }`,
        ],
        [
          'hold and concatenate current page',
          `const chunks=[]
       let current
       for(const {page,text} of spans){
         if(current?.page!==page){
           current={page,parts:''}
           chunks.push(current)
         }
         current.parts+=text??''
       }`,
        ],
        [
          'single-pass page joins',
          `const chunks=[]
       for(const {page,text} of spans){
         if(chunks.at(-1)?.page!==page)chunks.push({page,parts:[]})
         chunks.at(-1).parts.push(text)
       }`,
        ],
      ]
      return options.map(([name, body], i) => {
        let code = section(src, '  const chunks', '  let text =', body)
        if (i === 2 || i === 3) code = code.replace("chunk.parts.join('')", 'chunk.parts')
        if (i === 4)
          code = section(
            src,
            '  const chunks',
            '  return { text: text.trimEnd()',
            `let text='', page, part=''
       const sourcePages=[],pageBreaks=[]
       function finish() {
         if(!text) part=part.trimStart()
         if(part.trim()) {
           if(sourcePages.length) pageBreaks.push(text.length)
           sourcePages.push(page)
         }
         text+=part
         part=''
       }
       for(const span of spans){
         if(span.page!==page) {
           if(part) finish()
           page=span.page
         }
         part+=span.text??''
       }
       finish()`,
          )
        return [name, code]
      })
    },
    (lib) =>
      [
        ...spanSets,
        [],
        [
          { page: 1, text: ' ' },
          { page: 2, text: '\t😄 ' },
          { page: 1, text: '文' },
        ],
      ].map((s) => lib.selectedText(s)),
  )

  await group(
    61,
    'conversation history',
    chat,
    (lib) => turns.map(({ messages }, i) => lib.historyFor({ messages }, i % 5)),
    10,
    (src) => {
      const options = [
        ['inline pair checks', false, 'unshift'],
        ['one predicate per message', true, 'unshift'],
        ['append then reverse pairs', false, 'reverse'],
        ['fill backwards into fixed buffer', false, 'fixed'],
        ['append references before projection', true, 'project'],
      ]
      const checks = (m) =>
        `${m}.partial||${m}.scope==='compare'||${m}.compare!=null||typeof ${m}.content!=='string'||!${m}.content.trim()`
      return options.map(([name, helper, order]) => {
        const ask = '{role:u.role,content:u.content}',
          reply = '{role:a.role,content:a.content}'
        const [init, test, add, finish] = {
          unshift: ['const result=[]', 'result.length<24', `result.unshift(${ask},${reply})`, 'result'],
          reverse: [
            'const result=[]',
            'result.length<24',
            `result.push(${reply},${ask})`,
            'result.reverse()',
          ],
          fixed: [
            'const result=new Array(24);let pos=24',
            'pos>0',
            `result[--pos]=${reply};result[--pos]=${ask}`,
            'result.slice(pos)',
          ],
          project: [
            'const result=[]',
            'result.length<24',
            'result.push(a,u)',
            'result.reverse().map(({role,content})=>({role,content}))',
          ],
        }[order]
        const body = `
       ${init}
       ${helper ? 'const omit=m=>' + checks('m') : ''}
       const ms=row.messages
       for(let i=ms.length-1;i>start&&${test};i--){
         const u=ms[i-1],a=ms[i]
         if(a.role!=='assistant'||u.role!=='user')continue
         i--
         if(${helper ? 'omit(u)||omit(a)' : checks('u') + '||' + checks('a')})continue
         ${add}
       }
       return ${finish}`
        return [name, section(src, '  const result =', '\n}\nconst pageNumber', body)]
      })
    },
    (lib) => turns.map((r, i) => [0, i % 5, 21, 59, 60].map((n) => lib.historyFor(r, n))),
  )

  await group(
    66,
    'citation membership',
    chat,
    (lib) => answers.map((m) => lib.citationInfo(m, 500)),
    5,
    (src) => {
      const loop = section(
        src,
        '  const approved =',
        '  // Old questions',
        `
      const approved=new Set()
      for (const n of supplied) if (pageNumber(n,count)) approved.add(n)`,
      )
      const scan = (code) =>
        section(
          code,
          '    for (const match of String(message.content)',
          '      const n = Number(match[1])',
          String.raw`
       const text=String(message.content)
       const label=/\[p\.\s*(\d+)\]/g
       let match
       while((match=label.exec(text))){`,
        )
      const unique = (code) =>
        code
          .replace('const approved=new Set()', 'const approved=new Set();let last')
          .replace(
            'if (pageNumber(n,count)) approved.add(n)',
            'if(n!==last&&pageNumber(n,count)){approved.add(n);last=n}',
          )
      const direct = (code) =>
        section(
          code,
          '  const approved =',
          '  // Old questions',
          `
       const approved=new Set()
       for(let i=0;i<supplied.length;i++){
         const n=supplied[i]
         if(pageNumber(n,count))approved.add(n)
       }`,
        )
      return [
        ['stream validated members', loop],
        ['deduplicate adjacent page runs', unique(loop)],
        ['regex exec for page markers', scan(src)],
        ['indexed validation and exec', scan(direct(src))],
        [
          'sorted readable context with validated fallback',
          scan(src)
            .replace(
              'const approved = new Set(supplied.filter((n) => pageNumber(n, count)))',
              `let ordered=message.scope==='readable' && supplied.length>=16
        for(let i=0;ordered && i<supplied.length;i++)
          ordered=pageNumber(supplied[i],count) && (!i||supplied[i]>supplied[i-1])
        let approved=ordered?null:new Set(supplied.filter((n)=>pageNumber(n,count)))
        let checks=0`,
            )
            .replace(
              'const n = Number(match[1])',
              'const n = Number(match[1]); if(!approved && ++checks>8) approved=new Set(supplied)',
            )
            .replace('|| approved.has(n)', '|| (approved?approved.has(n):supplied.includes(n))')
            .replace('context: [...approved]', 'context: approved?[...approved]:supplied.slice()'),
        ],
      ]
    },
    (lib) =>
      [
        ...answers,
        ...[
          [1, , 3, ...list(32, (i) => i + 4)],
          [1, 2, 3, 5, 2, ...list(32, (i) => i + 4)],
          list(160, (i) => i * 2 + 1),
          list(220, (i) => i + 9),
        ].map((sourcePages) => ({
          sourcePages,
          scope: 'readable',
          content: list(90, (i) => '[p. ' + (i + 1) + ']').join(' '),
        })),
      ].flatMap((m) => [3, 500, 1000].map((count) => lib.citationInfo(m, count))),
  )

  await group(
    71,
    'full text scope',
    chat,
    (lib) => {
      let bytes = 0
      for (const row of scoped(lib)) bytes += Buffer.byteLength(row.material)
      return bytes
    },
    6,
    (src) => {
      const material = "included.map((n) => '[p. ' + n + '] ' + pages[n - 1].body).join('\\n')"
      const options = [
        [
          'flat alternating label and text chunks',
          `const chunks=[]
      if(!stopped)for(const n of included)chunks.push((chunks.length?'\\n':'')+'[p. '+n+'] ',pages[n-1].body)`,
          "chunks.join('')",
        ],
        [
          'deferred rope concatenation',
          `let text=''
      if(!stopped)for(const n of included)text+=(text?'\\n':'')+'[p. '+n+'] '+pages[n-1].body`,
          'text',
        ],
        [
          'preallocate one chunk per page',
          `const chunks=new Array(included.length)
      if(!stopped)for(let i=0;i<included.length;i++){
        const n=included[i]
        chunks[i]='[p. '+n+'] '+pages[n-1].body
      }`,
          "chunks.join('\\n')",
        ],
        ['pack labels and pages while validating', '', "chunks.join('')"],
        [
          'preallocate interleaved chunks',
          `const chunks=new Array(included.length*2)
      if(!stopped)for(let i=0;i<included.length;i++){
        const n=included[i]
        chunks[2*i]=(i?'\\n':'')+'[p. '+n+'] '
        chunks[2*i+1]=pages[n-1].body
      }`,
          "chunks.join('')",
        ],
      ]
      return options.map(([name, init, value], i) => {
        let code = src
          .replace(material, value)
          .replace('  return {\n    pending,', init + '\n  return {\n    pending,')
        if (i === 3)
          code = code
            .replace('const pending = [],', 'const chunks=[],pending = [],')
            .replace(
              'else included.push(i + 1)',
              `else { included.push(i+1);if (!pending.length && (scope!=='whole'||!missing.length))chunks.push((chunks.length?'\\n':'')+'[p. '+(i+1)+'] ',pages[i].body) }`,
            )
        return [name, code]
      })
    },
    scoped,
  )

  await group(
    76,
    'figure crop',
    vision,
    (lib) => frames.map((item) => lib.frameFor(item, lines)),
    2,
    (src) => {
      const column = src.slice(src.indexOf('  const column = lines'), src.indexOf('  let top, bottom'))
      const defer = (code) =>
        code
          .replace(column, '')
          .replace('    const above = column', column + '    const above = column')
          .replace('const parts = lines.filter', "const parts = item.kind!=='fig'?[]:lines.filter")
      const nearest = (code) =>
        section(
          code,
          '  const nearest = lines',
          '  const parts = lines',
          `
      let nearest, distance=0.018
      for(const line of lines){
        const delta=Math.abs(line.y-y)
        if(delta<distance && Math.abs(line.x-item.x)<0.035){nearest=line;distance=delta}
      }`,
        )
      const grouped = (code) =>
        section(
          code,
          '  const nearest = lines',
          '  const single =',
          String.raw`
      let nearest, distance=0.018, other=false
      const parts=[]
      for(const l of lines){
        const delta=Math.abs(l.y-y)
        if(delta<distance && Math.abs(l.x-item.x)<0.035){nearest=l;distance=delta}
        if(item.kind==='fig'&&l.y<y&&l.y>y-0.4&&/^\([a-h]\)\s/i.test(l.text))parts.push(l)
        if(delta<0.16&&l.x>=0.47&&l.x<0.67&&l.w>0.21)other=true
      }
      const multipart=parts.length>1
      const across=multipart||(nearest&&nearest.x<0.41&&nearest.x+nearest.w>0.57)`,
        )
      const bins = (code) =>
        section(
          code.replace(column, ''),
          '    const above = column',
          '    const prose =',
          `
       const above=[],below=[]
       for(const l of lines){
         if(!(l.x>=left-0.01&&l.x<right-0.018))continue
         if(l.bottom<y-0.003&&l.bottom>y-0.62)above.push(l)
         if(l.y>=(item.bottom||y)-0.001&&l.y<y+0.6)below.push(l)
       }`,
        )
      const direct = (code) =>
        section(
          code,
          '    const before = Math.max(',
          '    if (multipart)',
          String.raw`
       let before=Math.max(0.025,y-0.59), after=Math.min(0.975,y+0.58)
       for(const l of above)if(barrier(l))before=Math.max(before,l.bottom+Math.max(0.006,(l.bottom-l.y)*0.33))
       for(const l of below)if(barrier(l))after=Math.min(after,l.y-0.006)
       let up=0,down=0
       if(item.kind==='table'){
         for(const l of below)if(l.y<=after&&l.text.length<26&&/\d/.test(l.text))down++
         if(down>=4)for(const l of above)if(l.y>=before&&l.text.length<26&&/\d/.test(l.text))up++
       }
       const under=item.kind==='table'?(down>=4&&down>up)||(y-before<0.042&&after-y>0.09):y-before<0.06&&after-y>0.1`,
        )
      return [
        ['nearest without sorting', nearest(src)],
        ['skip irrelevant equation and table passes', defer(src)],
        ['combined line classification', defer(grouped(src))],
        ['single pass column partition', bins(grouped(src))],
        ['stream boundaries and row counts', direct(bins(grouped(src)))],
      ]
    },
    (lib) =>
      [lines, lines.slice().reverse(), lines.slice(0, 40), []].flatMap((ls) =>
        frames.map((item) => lib.frameFor(item, ls)),
      ),
  )

  const batches = (lib) => list(9, (i) => lib.catalogue(fixtures.slice(0, (i + 1) * 10)))
  await group(81, 'catalogue growth', vision, batches, 4, (src) => {
    const merge = (code) =>
      section(
        code,
        '      if (!mentions.has(tag)) mentions.set(tag, [])\n      const group',
        '\n    }\n  }\n  const explicit',
        `      const group=mentions.get(tag)
      if(!group)mentions.set(tag,refs.slice())
      else for(const ref of refs)group.push(ref)`,
      )
    const indexed = (code) =>
      section(
        code,
        '    for (const e of part.entries)',
        '    for (const [tag, refs]',
        `
      for(let i=0;i<part.entries.length;i++)entries.push(part.entries[i])
      for(let i=0;i<part.blocks.length;i++)blocks.push(part.blocks[i])`,
      )
    const spread = (code) =>
      section(
        code,
        '    for (const e of part.entries)',
        '    for (const [tag, refs]',
        `
       if(part.blocks.length<1024){
         entries.push(...part.entries)
         blocks.push(...part.blocks)
       }else{
         for(const e of part.entries)entries.push(e)
         for(const b of part.blocks)blocks.push(b)
       }`,
      )
    const explicit = (code) =>
      section(
        code,
        '  const explicit = new Set(',
        '  const filtered =',
        `
      const explicit=new Set()
      for(const e of entries)if(e.tag&&/[:：]/.test(e.text.slice(0,e.label.length+2)))explicit.add(e.tag)`,
      )
    const allocated = (code) =>
      code
        .replace(
          '    blocks = []\n  for (const page of pages)',
          `    blocks = new Array(pages.reduce((n,p)=>n+(p?.blocks?.length||0),0))
      let position=0
      for (const page of pages)`,
        )
        .replace(
          'for (const b of part.blocks) blocks.push(b)',
          'for (const b of part.blocks) blocks[position++]=b',
        )
    return [
      ['copy first reference list', merge(src)],
      ['indexed entry and block copies', indexed(merge(src))],
      ['bounded bulk copy per page', spread(merge(src))],
      [
        'preallocate merged blocks',
        allocated(merge(src)),
        'requires an array of pages instead of iterable',
      ],
      [
        'bounded concatenation and stream explicit tags',
        explicit(merge(src))
          .replace(
            '    blocks = []\n  for (const page of pages)',
            '    parts = []\n  for (const page of pages)',
          )
          .replace('for (const b of part.blocks) blocks.push(b)', 'parts.push(part.blocks)')
          .replace(
            'return { entries: filtered, mentions, blocks }',
            'return { entries: filtered, mentions, blocks:parts.length<1024?[].concat(...parts):parts.flat() }',
          ),
      ],
    ]
  })

  await group(
    86,
    'table extraction',
    table,
    (lib) => grids.map((p) => lib.readTable(p, 'table1')),
    4,
    (src) => {
      const partial = (code) =>
        code.replace('if (right) return narrow', 'if (right || side.length===blocks.length) return narrow')
      const bounds = (code) =>
        code
          .replace(
            '![b.x, b.y, b.bottom].every((n) => Number.isFinite(n) && n >= 0 && n <= 1)',
            '!valid(b.x)||!valid(b.y)||!valid(b.bottom)',
          )
          .replace(
            'export function readTable',
            'const valid=n=>Number.isFinite(n)&&n>=0&&n<=1\nexport function readTable',
          )
      const rows = (code) =>
        section(
          code,
          '    row.top = Math.min',
          '  }\n  return result',
          `
       row.top=row.cells[0].y
       row.text=row.cells[0].text
       for(let i=1;i<row.cells.length;i++){
         const cell=row.cells[i]
         row.top=Math.min(row.top,cell.y)
         row.text+=' '+cell.text
       }`,
        )
      const cells = (code) =>
        code.replace(
          'return { output, labels, records, cells: new Set(rows.flatMap((r) => r.cells)), header: header.cells }',
          `const cells=new Set()
      for(const row of rows)for(const b of row.cells)cells.add(b)
      return {output, labels, records, cells, header:header.cells}`,
        )
      const skip = (code) =>
        code.replace(
          'const lines = byLine(candidates)',
          'if(candidates.length<4)return\n  const lines = byLine(candidates)',
        )
      return [
        ['avoid identical narrow and wide grids', partial(src)],
        ['scalar coordinate validation', bounds(partial(src))],
        ['build text and minimum y together', rows(partial(src))],
        ['stream retained cell set', cells(partial(src))],
        ['combined validation and short regions', skip(cells(rows(bounds(partial(src)))))],
      ]
    },
    (lib) =>
      grids.flatMap((p) => [
        lib.readTable(p, 'table1'),
        lib.readTable(p, 'table2'),
        lib.readTable({ ...p, body: p.body + 'x' }, 'table1'),
      ]),
  )

  const typing = (lib) => {
    const fresh = questions.map((p) => ({ ...p }))
    return edits.map((q) => lib.selectEvidence(fresh, q))
  }
  await group(91, 'related page typing', research, typing, 1, (src) =>
    [64, 128, 256, 1024, 2048].map((n) => [
      'prefix buckets ' + n,
      src.replace('const buckets = 512', 'const buckets = ' + n),
      n > 512 ? 'larger tables reduce coverage under the fixed index budget' : undefined,
    ]),
  )

  const store = { db }
  const checks = (lib) => pairs.map((input) => lib.inspectPair(store, input))
  await group(
    96,
    'compare evidence',
    pair,
    checks,
    2,
    (src) => {
      const query = src.match(/'(SELECT p.body[^']+)'/)[1]
      const combined =
        'SELECT p.body AS current,q.body AS other,b.title AS title FROM pages p JOIN papers a ON a.id=p.paper CROSS JOIN pages q JOIN papers b ON b.id=q.paper WHERE p.paper=? AND p.num=? AND a.deleted=0 AND q.paper=? AND q.num=? AND b.deleted=0'
      const statements = (sql, body, cached = true) => {
        const prepare = cached
          ? `let row=statements.get(store.db)
          if(!row){
            row=store.db.prepare('${sql}')
            statements.set(store.db,row)
          }`
          : `const row=store.db.prepare('${sql}')`
        const code = section(
          src,
          '  const row = store.db.prepare',
          '\n}\n\nfunction inspectPair',
          prepare + '\n' + body,
        )
        return cached
          ? code.replace('// Only read', 'const statements=new WeakMap()\n\n// Only read')
          : code
      }
      const tail = src.slice(src.indexOf('  if (!first?.body'), src.indexOf('\n}\n\nfunction inspectPair'))
      const joinRows = `const result=row.get(paper,page,compare.paper,compare.page)
       if(!result?.current?.trim()||!result.other?.includes(quote))return
       return {current:result.current,title:result.title}`
      return [
        [
          'reuse prepared query per database',
          statements(
            query,
            src.slice(src.indexOf('  const first ='), src.indexOf('\n}\n\nfunction inspectPair')),
          ),
        ],
        [
          'check excerpt before reading current page',
          statements(
            query,
            `const second=row.get(compare.paper,compare.page)
         if(!second?.body?.includes(quote))return
         const first=row.get(paper,page)
         if(!first?.body?.trim())return
         return {current:first.body,title:second.title}`,
          ),
        ],
        [
          'one prepared union of both pages',
          statements(
            query + ' UNION ALL ' + query,
            `const [first,second]=row.all(paper,page,compare.paper,compare.page)
        ${tail}`,
          ),
        ],
        ['one indexed join per lookup', statements(combined, joinRows, false)],
        [
          'reuse tuple query and check excerpt first',
          statements(
            query,
            `const second=row.get(compare.paper,compare.page)
         if(!second?.[0]?.includes(quote))return
         const first=row.get(paper,page)
         if(!first?.[0]?.trim())return
         return {current:first[0],title:second[1]}`,
          ).replace(
            'statements.set(store.db,row)',
            'row.setReturnArrays(true);statements.set(store.db,row)',
          ),
        ],
      ]
    },
    (lib) => {
      const live = checks(lib)
      const example = pairs[1]
      const formatted = lib.comparison(
        store,
        {
          ...example,
          scope: 'compare',
          expected: {},
          preference: {},
          question: 'Difference?',
          context: '原文 statement 2 ; '.repeat(160),
        },
        'policy',
      )
      db.exec('UPDATE papers SET deleted=1')
      const deleted = checks(lib)
      db.exec('UPDATE papers SET deleted=0')
      const stale = lib.inspectPair(store, { ...example, compare: { ...example.compare, text: 'changed' } })
      return { live, formatted, deleted, stale }
    },
  )
  if (!only) assert.equal(trials.length, verify ? 10 : 50)
  console.log(JSON.stringify(trials, null, 2))
} finally {
  db.close()
  rmSync(temp, { recursive: true, force: true })
}
