'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { createAI, defaults } = require('../../desktop/connect/ai.cjs')

async function read(t, response, contentType = 'text/event-stream') {
  // Split between every single byte, including CRLF and UTF-8 sequences.
  const records = []
  const done = Promise.withResolvers()
  t.mock.method(
    global,
    'fetch',
    async () =>
      new Response(
        new ReadableStream({
          start(c) {
            for (const byte of Buffer.from(response)) c.enqueue(Uint8Array.of(byte))
            c.close()
          },
        }),
        { headers: { 'Content-Type': contentType } },
      ),
  )
  const ai = createAI({
    electron: {},
    config: () => ({
      ...defaults,
      provider: 'local',
      local: { base: 'http://127.0.0.1:11434/v1', model: 'test' },
    }),
    send: (e) => {
      records.push(e)
      if (e.type === 'done' || e.type === 'error') done.resolve()
    },
  })
  try {
    ai.start({ id: 'q', question: 'How?' })
    await done.promise
    return {
      text: records
        .filter((e) => e.type === 'delta')
        .map((e) => e.text)
        .join(''),
      last: records.at(-1),
      records,
    }
  } finally {
    ai.disconnect()
  }
}

test('multi-line SSE with byte-fragmented Unicode and mixed line boundaries retains exact text', async (t) => {
  const response =
    ': heartbeat\r\ndata: {"choices": [\r\ndata: {"delta": {"content": "正文🌙"}}]}\r\n\r\n' +
    'data: {"choices":[{"delta":{"content":" [p. 5]"}}]}\r\rdata: [DONE]\r\r'
  const { text, last } = await read(t, response)
  assert.equal(text, '正文🌙 [p. 5]')
  assert.equal(last.type, 'done')
})
test('a final truncated chunk remains available to recover, without treating it as complete', async (t) => {
  const response =
    'data: {"choices":[{"delta":{"content":"a"}}]}\n\n' +
    'data: {"choices":[{"delta":{"content":"b"},"finish_reason":"length"}]}\n\n'
  const { text, last } = await read(t, response)
  assert.equal(text, 'ab')
  assert.equal(last.type, 'error')
  assert.match(last.text, /Incomplete/)
})
test('malformed model output does not surface provider payloads or a false completion', async (t) => {
  const { text, last } = await read(t, 'data: {"private":"do-not-echo"\n\ndata: [DONE]\n\n')
  assert.equal(text, '')
  assert.equal(last.type, 'error')
  assert(!last.text.includes('do-not-echo'))
})
test('a one-shot JSON response cannot pass nested provider metadata into a token readout', async (t) => {
  const data = {
    choices: [{ message: { content: 'yes' } }],
    usage: { prompt_tokens: 4, total_tokens: { unexpected: true } },
  }
  const { text, last, records } = await read(t, JSON.stringify(data), 'application/json')
  assert.equal(text, 'yes')
  assert.equal(last.type, 'done')
  const usage = records.find((e) => e.type === 'usage')?.usage
  assert.equal(usage.inputTokens, 4)
  assert.equal(usage.totalTokens, undefined)
})
test('a completion sentinel discards subsequent malformed or stale deltas', async (t) => {
  const response = 'data: {"choices":[{"delta":{"content":"saved"}}]}\n\ndata: [DONE]\n\ndata: invalid\n\n'
  const { text, last } = await read(t, response)
  assert.equal(text, 'saved')
  assert.equal(last.type, 'done')
})
