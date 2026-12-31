// Run with Node 24+ from a trusted checkout. All transport is in-process.
// Only the temporary library, disposable vault and supplied PDF are touched.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const pairs = 24,
  warmups = 2
const sample = readFileSync(join(root, 'sample/The-Reading-Gap.pdf'))
const read = (file) => readFileSync(file, 'utf8')
const write = writeFileSync
const clock = () => performance.now()
const elapsed = (start) => +(clock() - start).toFixed(6)
const transport = globalThis.fetch
const deny = () => {
  throw Error('Unmocked network operation')
}
globalThis.fetch = deny
function load(dir) {
  const from = createRequire(join(dir, 'desktop/main.cjs'))
  return {
    ...from('./store.cjs'),
    ...from('./connect/index.cjs'),
    ...from('../src/translation-service.js'),
  }
}
const versions = [load(resolve(process.argv[2] || join(root, 'tmp/iter200/base'))), load(root)]
const server = 'benchmark'
function zotero(file) {
  const article = {
    key: 'ARTICLE2',
    version: 1,
    data: {
      itemType: 'journalArticle',
      title: 'Reading observations',
      DOI: '10.1234/reading',
      creators: [{ creatorType: 'author', lastName: 'Reader' }],
      dateAdded: '2026-01-01T12:00:00Z',
    },
  }
  const pdf = {
    key: 'ATTACH22',
    version: 1,
    links: { enclosure: { length: sample.length } },
    data: {
      itemType: 'attachment',
      parentItem: article.key,
      filename: 'Article.pdf',
      contentType: 'application/pdf',
      dateAdded: '2026-01-01T12:00:01Z',
      dateModified: '2026-01-01T12:00:01Z',
    },
  }
  const items = new Map([
    [article.key, article],
    [pdf.key, pdf],
    [article.key + '/children?itemType=attachment', [pdf]],
    [pdf.key + '/file/view/url', pathToFileURL(file).href],
  ])
  const prefix = 'http://127.0.0.1:23119/api/' + ['users', 0, 'items', ''].join('/')
  return async (url, opts) => {
    assert(url.startsWith(prefix) && opts.method === 'GET' && opts.redirect === 'error')
    const path = url.slice(prefix.length)
    const data = path.startsWith('top?q=reading&') ? [article] : items.get(path)
    assert(data)
    return new Response(typeof data === 'string' ? data : JSON.stringify(data), {
      headers: {
        'Zotero-Server-ID': server,
        'Zotero-API-Version': '3',
      },
    })
  }
}

const base = 'https://fixture.invalid/v1'
const chat = { model: 'reading', effort: 'high' },
  extra = { model: 'figure', effort: 'medium' },
  tr = { model: 'translation', effort: 'low' }
const options = [chat, extra, tr]
const pieces = ['结果 🌙', ...Array(39).fill('样本 n = 42。'), ' [p. 2]']
const translated = '⟦PV1⟧ 样本为 42。\n⟦PV2⟧ 图 1。'
const source = '⟦PV1⟧ Sample size 42.\n⟦PV2⟧ Fig. 1.'
const loopback = 'http://127.0.0.1:6331/v1'
function service(protocol, local = false) {
  const host = local ? loopback : base
  const messages = protocol === 'anthropic'
  const menu = options.map(({ model: id, effort }) => ({
    id,
    ...(messages
      ? {
          capabilities: {
            effort: { [effort]: { supported: true } },
            image_input: { supported: id === 'figure' },
          },
        }
      : {
          supported_reasoning_efforts: [effort],
          input_modalities: id === 'figure' ? ['text', 'image'] : ['text'],
        }),
  }))
  const deltas = pieces.map((text) =>
    messages
      ? { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }
      : { choices: [{ delta: { content: text } }] },
  )
  const end = messages
    ? [{ type: 'message_delta', delta: { stop_reason: 'end_turn' } }, { type: 'message_stop' }]
    : [{ choices: [{ finish_reason: 'stop' }] }, '[DONE]']
  const encode = (events) =>
    Buffer.from(
      events.map((x) => 'data: ' + (typeof x === 'string' ? x : JSON.stringify(x)) + '\r\n\r\n').join(''),
    )
  const stream = encode([...deltas, ...end]),
    partial = encode(deltas.slice(0, 1))
  const state = { mode: 'ok', requests: [] }
  globalThis.fetch = async (url, { headers, method, body, redirect, signal }) => {
    assert.equal(redirect, 'error')
    assert.equal(headers['x-api-key'], !local && messages ? 'fixture' : undefined)
    assert.equal(headers.Authorization, !local && !messages ? 'Bearer fixture' : undefined)
    if (method === 'GET') {
      assert.equal(url, host + '/models')
      return Response.json({ data: menu })
    }
    assert.equal(url, host + (messages ? '/messages' : '/chat/completions'))
    const data = JSON.parse(body)
    assert(data.stream)
    assert.equal(
      messages ? data.output_config.effort : data.reasoning_effort,
      options.find((x) => x.model === data.model).effort,
    )
    state.requests.push(data)
    if (state.mode === 'hold')
      return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
    if (state.mode === 'limit')
      return new Response('ignored', { status: 429, headers: { 'retry-after': '3' } })
    if (data.model === tr.model)
      return Response.json(
        messages
          ? { content: [{ type: 'text', text: translated }], stop_reason: 'end_turn' }
          : { choices: [{ message: { content: translated } }] },
      )
    const bytes = state.mode === 'cut' ? partial : stream
    let cursor = 0
    return new Response(
      new ReadableStream({
        pull(c) {
          if (cursor >= bytes.length) return c.close()
          c.enqueue(bytes.subarray(cursor, cursor + 79))
          cursor += 79
        },
      }),
      { headers: { 'content-type': 'text/event-stream' } },
    )
  }
  return state
}
async function run({ Store, create, translationService }) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'pv-ab-')))
  const file = join(dir, 'Article.pdf'),
    vault = join(dir, 'Vault'),
    pack = join(dir, 'backup.json')
  const ms = {},
    outcome = {}
  async function time(name, fn) {
    const start = clock(),
      result = await fn()
    ms[name] = elapsed(start)
    return result
  }
  const store = new Store(join(dir, 'Library'))
  const electron = {
    dialog: {
      showOpenDialog: async ({ properties, defaultPath }) => {
        if (properties.includes('openDirectory')) return { filePaths: [vault] }
        assert.equal(defaultPath, file)
        return { filePaths: [file] }
      },
    },
    safeStorage: {
      isEncryptionAvailable: () => true,
      encryptString: (k) => Buffer.from(k),
      decryptString: (v) => v.toString(),
    },
  }
  let client, pending
  function open() {
    client?.close()
    client = create({
      store,
      dir,
      electron,
      zoteroRequest: zotero(file),
      send: (e) => {
        if (!pending || pending.id !== e.id) return
        if (e.type === 'delta') {
          pending.first ??= elapsed(pending.start)
          pending.text += e.text
        }
        if (e.type === 'done' || e.type === 'error') {
          pending.complete = elapsed(pending.start)
          pending.resolve(e)
        }
      },
    })
  }
  const call = (name, data = {}) => client.invoke('connect.' + name, data)
  try {
    mkdirSync(vault)
    write(file, sample)
    open()
    const [article] = await time('Zotero.search', () => call('zotero', { q: 'reading' }))
    assert.equal(article.title, 'Reading observations')
    const [pdf] = await time('Zotero.attachments', () => call('attachments', article))
    await time('Zotero.staleServer', () =>
      assert.rejects(call('attachment', { ...pdf, server: 'other' }), /library or item changed/),
    )
    const { id } = await time('Zotero.import', async () => {
      const { bytes, ...link } = await call('attachment', pdf)
      return store.importPDF(bytes, 'Article.pdf', {
        title: link.title,
        author: link.author,
        manual: true,
        zotero: link,
      })
    })
    assert.deepEqual(store.read(id), sample)
    const paper = { paper: id }
    const checked = await time('Zotero.recheck', () => call('zoteroCheck', paper))
    assert.equal(checked.current.key, pdf.key)
    outcome.zotero = [id, checked.current, article.title]
    const save = (label) => store.save(id, 'note', 'main', { html: '<p>' + label + '</p>' })
    save('First')
    store.save(id, 'chat', 'session', { messages: [{ role: 'user', content: 'private-sentinel' }] })
    store.save(id, 'marks', 'all', { items: [{ page: 2, id: 'quote', text: 'Evidence' }] })
    await time('Backup.export', () => write(pack, store.jsonBackup()))
    const copy = new Store(join(dir, 'Restored'))
    try {
      outcome.restore = await time('Backup.restore', () => copy.restoreReport(JSON.parse(read(pack))))
      assert.deepEqual(copy.read(id), sample)
      assert.deepEqual(copy.records(id), store.records(id))
    } finally {
      copy.close()
    }
    const sync = () => call('mirrorSync')
    await time('Obsidian.publish', async () => {
      await call('vault')
      await call('mirrorEnable', { allow: true, vault, zh: true })
      await sync()
    })
    const note = join(vault, (await call('mirrorPaper', paper)).note)
    const initial = read(note)
    assert(
      initial.includes('First') && initial.includes('Evidence') && !initial.includes('private-sentinel'),
    )
    assert.equal((await time('Obsidian.unchanged', sync)).written, 0)
    write(note, initial + 'Handwritten\n')
    save('Updated')
    await time('Obsidian.refresh', sync)
    const updated = read(note)
    assert(updated.endsWith('Handwritten\n') && updated.includes('Updated'))
    const external = updated.replace('Updated', 'External')
    write(note, external)
    save('Revised')
    const review = () => call('mirrorReview', paper)
    const ticket = await time('Obsidian.conflict', async () => {
      await sync()
      return review()
    })
    assert.equal((await call('mirrorPaper', paper)).state, 'conflict')
    assert.equal(read(note), external)
    write(note, external + 'Late edit')
    assert.equal((await time('Obsidian.stale', () => call('mirrorResolve', ticket))).state, 'conflict')
    assert.equal(read(note), external + 'Late edit')
    const result = await time('Obsidian.preserve', async () => call('mirrorResolve', await review()))
    assert.equal(result.state, 'synced')
    const recovered = await call('mirrorVersion', { ...paper, prior: (await review()).versions[0].prior })
    assert.equal(recovered, external + 'Late edit')
    outcome.preserved = ['Revised', 'External', 'Late edit', 'Handwritten'].map((s) =>
      read(note).includes(s),
    )
    assert(outcome.preserved.every(Boolean))
    await call('mirrorDisable')

    for (const protocol of ['openai', 'anthropic']) {
      const api = service(protocol)
      const measure = (k, fn) => time(protocol + '.' + k, fn)
      const cfg = {
        provider: 'api',
        translation: 'api',
        api: { base, model: chat.model, protocol, key: 'fixture' },
        choices: { api: { ...chat, presets: [extra] } },
        translationChoices: { api: tr },
      }
      const selected = await measure('save', () => call('save', cfg))
      const status = await measure('reopen', () => {
        open()
        return call('status')
      })
      assert.equal(status.binding, selected.binding)
      assert.deepEqual(status.routes.api.presets, [extra])
      const menu = await measure('models', () => call('models', { provider: 'api' }))
      assert.equal(menu.items.length, 3)
      const expected = translationService(status, (_, en) => en).expected
      const preference = { provider: 'api', binding: status.binding, ...extra }
      const ask = {
        id: 'question',
        question: 'Sample size?',
        context: '[p. 2] n = 42',
        history: [
          { role: 'user', content: 'Location?' },
          { role: 'assistant', content: 'Table 2' },
        ],
      }
      async function answer(data = ask) {
        pending = { ...Promise.withResolvers(), id: data.id, start: clock(), text: '' }
        await call('ask', data)
        if (api.mode === 'hold') await call('stop', { id: data.id })
        const event = await pending.promise
        if (api.mode === 'ok') {
          assert.equal(event.type, 'done')
          assert.equal(pending.text, pieces.join(''))
        } else assert.equal(event.type, 'error')
        return event
      }
      await answer()
      ms[protocol + '.answer'] = pending.complete
      ms[protocol + '.firstDelta'] = pending.first
      assert.equal(api.requests.at(-1).model, chat.model)
      await measure('switchVision', () =>
        answer({ ...ask, preference, image: 'data:image/png;base64,AQID' }),
      )
      const switched = api.requests.at(-1)
      assert.equal(switched.model, extra.model)
      assert(JSON.stringify(switched.messages).includes('AQID'))
      const translate = () => call('translate', { id: 'translate', text: source, lang: 'zh', expected })
      assert.equal(await measure('translate', translate), translated)
      assert.equal(api.requests.at(-1).model, tr.model)
      assert(JSON.stringify(api.requests.at(-1)).includes('PV2'))
      api.mode = 'cut'
      await measure('interrupted', () => answer())
      assert.equal(pending.text, pieces[0])
      api.mode = 'hold'
      assert((await measure('cancel', () => answer())).cancelled)
      api.mode = 'ok'
      await measure('resume', () => answer())
      await measure('rateLimitRetry', async () => {
        api.mode = 'limit'
        await assert.rejects(translate(), /429.*retry-after=3/)
        api.mode = 'ok'
        assert.equal(await translate(), translated)
      })
      const count = api.requests.length
      await measure('revoke', async () => {
        await call('disconnect', { provider: 'api' })
        await assert.rejects(call('ask', { ...ask, preference }), /Connection changed/)
        await assert.rejects(translate(), /provider changed/)
      })
      assert.equal(api.requests.length, count)
      assert(!JSON.stringify(api.requests).includes('private-sentinel'))
      outcome[protocol] = [menu.items, api.requests]
    }
    const local = service('openai', true)
    const route = await time('Local.probeSave', async () => {
      const endpoint = { base: loopback, model: chat.model }
      await call('models', { provider: 'local', local: endpoint })
      return call('save', {
        provider: 'local',
        translation: 'local',
        local: endpoint,
        choices: { local: { ...chat, enabled: true, presets: [extra] } },
        translationChoices: { local: tr },
      })
    })
    const expected = translationService(route, (_, en) => en).expected
    assert.equal(route.catalog.items.find((x) => x.id === extra.model).vision, true)
    const text = () => call('translate', { id: 'local', expected, text: source, lang: 'zh' })
    assert.equal(await time('Local.translate', text), translated)
    const changed = await time('Local.changeProtocol', async () => {
      const status = await call('save', { local: { protocol: 'anthropic' } })
      await assert.rejects(text(), /provider changed/)
      return status
    })
    assert.notEqual(changed.binding, route.binding)
    assert.equal(local.requests.length, 1)
    outcome.local = local.requests
    return { ms, outcome }
  } finally {
    globalThis.fetch = deny
    client?.close()
    store.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  }
}
const samples = new Map()
try {
  for (let i = -warmups; i < pairs; i++) {
    const runs = []
    for (const v of i % 2 ? [1, 0] : [0, 1]) runs[v] = await run(versions[v])
    const [a, b] = runs
    assert.deepEqual(a.outcome, b.outcome)
    if (i < 0) continue
    for (const [task, before] of Object.entries(a.ms)) {
      const after = b.ms[task]
      assert(before > 0 && after > 0)
      if (!samples.has(task)) samples.set(task, [])
      samples.get(task).push([before, after])
    }
  }
} finally {
  globalThis.fetch = transport
}
const results = Array.from(samples, ([task, samples]) => {
  const [a, b] = [0, 1].map((v) => samples.map((s) => s[v]).sort((x, y) => x - y))
  const median = (x) => +((x[pairs / 2 - 1] + x[pairs / 2]) / 2).toFixed(7)
  const p95 = (x) => x[Math.ceil(pairs * 0.95) - 1]
  return {
    task,
    before: median(a),
    after: median(b),
    beforeP95: p95(a),
    afterP95: p95(b),
    equal: true,
    samples,
  }
})
console.log(
  JSON.stringify({ node: process.version, pairs, warmups, unit: 'ms', results }, null, 2).replace(
    /\[\s*([.0-9]+),\s*([.0-9]+)\s*\]/g,
    '[$1, $2]',
  ),
)
