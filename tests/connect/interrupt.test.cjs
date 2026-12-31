'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { setTimeout: sleep } = require('node:timers/promises')
const { createAI, defaults } = require('../../desktop/connect/ai.cjs')
function fixture() {
  const events = []
  const wait = Promise.withResolvers()
  const ai = createAI({
    electron: {},
    config: () => ({
      ...defaults,
      provider: 'local',
      translation: 'local',
      local: { base: 'http://127.0.0.1:11434', model: 'test' },
    }),
    send: (event) => {
      events.push(event)
      if (event.type === 'delta') wait.resolve()
    },
  })
  return { ai, events, first: wait.promise }
}
const bytes = Buffer.from('data: {"choices":[{"delta":{"content":"正文"}}]}\n\n')
async function within(p) {
  const cancel = new AbortController()
  try {
    return await Promise.race([
      p,
      sleep(600, 0, { signal: cancel.signal }).then(() => assert.fail('Stop remained pending.')),
    ])
  } finally {
    cancel.abort()
  }
}
test('stop cancels the active response reader even when transport ignores AbortSignal', async (t) => {
  let cancelled = 0
  t.mock.method(
    global,
    'fetch',
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(bytes)
          },
          cancel() {
            cancelled++
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      ),
  )
  const { ai, events, first } = fixture()
  ai.start({ id: 'q', question: 'Wait' })
  await within(first)
  assert.equal(ai.stop('q'), true)
  await sleep(10)
  assert.deepEqual(
    events.map((e) => e.type),
    ['delta', 'error'],
  )
  assert.equal(events[1].cancelled, true)
  assert.equal(cancelled, 1)
  assert.equal(ai.stop('q'), false)
})
test('disconnect rejects a pending translation before response headers, without a late success', async (t) => {
  const response = Promise.withResolvers()
  t.mock.method(global, 'fetch', () => response.promise)
  const { ai, events } = fixture()
  const pending = ai.start({ id: 'tr', text: 'Sample', lang: 'zh' }, true)
  ai.disconnect('local')
  await assert.rejects(within(pending), /Stopped/)
  response.resolve(new Response(bytes))
  await sleep(10)
  assert.equal(ai.stop('tr'), false)
  assert.deepEqual(events, [])
})
test('the stream ends at the protocol terminator even if the HTTP connection stays open', async (t) => {
  let cancelled = 0
  t.mock.method(
    global,
    'fetch',
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(bytes)
            controller.enqueue(Buffer.from('data: [DONE]\n\n'))
          },
          cancel() {
            cancelled++
          },
        }),
      ),
  )
  const { ai, events, first } = fixture()
  ai.start({ id: 'q', question: 'Read the sample' })
  await within(first)
  await sleep(10)
  assert.deepEqual(
    events.map((e) => e.type),
    ['delta', 'done'],
  )
  assert.equal(cancelled, 1)
  assert.equal(ai.stop('q'), false)
})
