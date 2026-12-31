const { test } = require('node:test')
const assert = require('node:assert/strict')
const { mkdtempSync, rmSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { Store } = require('../../desktop/store.cjs')
const { create } = require('../../desktop/connect/index.cjs')
const { format } = require('../../desktop/connect/ai.cjs')
const { conversation } = require('../../desktop/connect/reading.cjs')

async function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'pv-compare-'))
  const store = new Store(dir)
  const a = store.importPDF(Buffer.from('%PDF-A'), 'local-title-A.pdf').id
  const b = store.importPDF(Buffer.from('%PDF-B'), 'local-title-B.pdf').id
  const context = 'Our baseline covers two tasks.'
  store.index(a, 2, { body: context, blocks: [] })
  store.index(b, 2, {
    body: 'Hidden prefix. The other baseline covers one task. Hidden suffix.',
    blocks: [],
  })
  const compare = { paper: b, page: 2, text: '…The other baseline covers one task.…' }
  const requests = []
  let resolve
  const done = new Promise((r) => {
    resolve = r
  })
  t.mock.method(global, 'fetch', async (url, options) => {
    requests.push({ url, ...JSON.parse(options.body) })
    return Response.json({ choices: [{ message: { content: 'Different splits. [A p. 2] [B p. 2]' } }] })
  })
  const client = create({
    dir,
    store,
    electron: { safeStorage: {} },
    send: (e) => {
      if (['done', 'error'].includes(e.type)) resolve(e)
    },
  })
  t.after(() => {
    client.close()
    store.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const invoke = (op, data) => client.invoke('connect.' + op, data)
  const local = { base: 'http://127.0.0.1:9221/v1', model: 'control' }
  const saved = await invoke('save', { provider: 'local', local })
  const { model, effort, binding, provider } = saved.routes.local
  const data = {
    id: 'trial',
    question: 'What differs?',
    scope: 'compare',
    paper: a,
    page: 2,
    context,
    compare,
    preference: { model, effort, binding, provider },
    expected: { provider, model, effort, base: local.base },
    history: [
      { role: 'user', content: 'Old question' },
      { role: 'assistant', content: 'Old secret' },
    ],
    threadId: 'old-thread',
  }
  return { a, b, data, invoke, store, requests, done }
}
test('the same page number from two PDFs keeps distinct labels and sends only the selected B excerpt', async (t) => {
  const { a, b, data, invoke, store, requests, done } = await fixture(t)
  assert.deepEqual(await invoke('compare', data), { ok: true, title: 'local-title-B' })
  const job = format(data, false, store)
  assert(job.ephemeral)
  assert(!job.threadId && !job.history.length)
  await invoke('ask', data)
  assert.equal((await done).type, 'done')
  assert.equal(requests.length, 1)
  const sent = requests[0].messages
  assert.equal(sent.length, 2)
  const payload = JSON.parse(sent.at(-1).content)
  assert.deepEqual(payload.sources, [
    { label: '[A p. 2]', text: data.context },
    { label: '[B p. 2]', text: data.compare.text },
  ])
  for (const unavailable of [a, b, 'local-title', 'Old secret', 'old-thread', 'Hidden', '9221'])
    assert(!JSON.stringify(sent).includes(unavailable))
})
test('a removed paper, different page, stale OCR and forged excerpts fail before providers receive them', async (t) => {
  const { a, b, data, invoke, store, requests } = await fixture(t)
  for (const edit of [
    { paper: a },
    { page: 3 },
    { text: '…' },
    { text: 'invented' },
    { text: 'x'.repeat(513) },
    { page: '2' },
  ]) {
    const changed = { ...data, compare: { ...data.compare, ...edit } }
    assert.deepEqual(await invoke('compare', changed), { ok: false })
    await assert.rejects(invoke('ask', changed))
  }
  for (const edit of [
    { context: 'new text' },
    { scope: 'whole' },
    { page: 42 },
    { image: 'data:image/png;base64,YQ==' },
    { compare: undefined },
  ]) {
    await assert.rejects(invoke('ask', { ...data, ...edit }))
  }
  store.patch(b, { deleted: 1 })
  assert.deepEqual(await invoke('compare', data), { ok: false })
  await assert.rejects(invoke('ask', data))
  store.patch(b, { deleted: 0 })
  store.index(b, 2, { body: 'OCR replaced.', blocks: [] })
  await assert.rejects(invoke('ask', data))
  assert(!requests.length)
})
test('comparison never silently inherits current provider defaults or a replacement connection', async (t) => {
  const { data, invoke, requests } = await fixture(t)
  await assert.rejects(invoke('ask', { ...data, preference: undefined }))
  await assert.rejects(invoke('ask', { ...data, expected: undefined }))
  await invoke('save', { local: { base: 'http://127.0.0.1:9222/v1', model: 'control' } })
  await assert.rejects(invoke('ask', data))
  assert(!requests.length)
})
test('comparison turns are excluded from normal history and extracted early questions', () => {
  const items = Array.from({ length: 10 }, (_, i) => [
    { role: 'user', content: 'sensitive question ' + i, scope: 'compare' },
    { role: 'assistant', content: 'sensitive answer ' + i, compare: { paper: 'B' } },
  ]).flat()
  const ordinary = [
    { role: 'user', content: 'same page?' },
    { role: 'assistant', content: 'yes' },
  ]
  assert.deepEqual(conversation([...items, ...ordinary]), { history: ordinary })
})
