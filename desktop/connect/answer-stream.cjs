'use strict'
const invalid = '回复格式错误，请检查服务 · Invalid response from the provider.'
const incomplete = '回答中断或超出长度，请重试或缩短选段 · Incomplete result. Retry or shorten the excerpt.'
const empty = '无输出，请检查模型和额度 · No output. Check the model and its usage limits.'
const limit = 16_000_000

// JSON responses and event-stream messages share validation. Keep partial
// text on length limits. A malformed provider record must never echo its body.
async function readAnswer(response, signal, emit) {
  if (!response.body) throw Error(empty)
  const json = response.headers.get('content-type')?.includes('application/json')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let pending = '',
    line = '',
    output = '',
    complete = false,
    terminated = false,
    eof = false,
    cancelled = false,
    previousCR = false
  const cancel = () => {
    if (cancelled) return
    cancelled = true
    reader.cancel().catch(() => {})
  }
  function receive(data) {
    if (!data || typeof data !== 'object') throw Error(invalid)
    if (data.error) throw Error(incomplete)
    const choice = data.choices?.[0]
    const delta = choice?.delta?.content ?? choice?.message?.content
    if (typeof delta === 'string' && delta.length) {
      if (output.length + delta.length > limit) throw Error(incomplete)
      output += delta
      emit({ type: 'delta', text: delta })
    }
    if (data.usage) {
      const usage = {}
      for (const [key, number] of [
        ['inputTokens', data.usage.prompt_tokens],
        ['outputTokens', data.usage.completion_tokens],
        ['totalTokens', data.usage.total_tokens],
      ])
        if (Number.isSafeInteger(number) && number >= 0) usage[key] = number
      if (Object.keys(usage).length) emit({ type: 'usage', usage })
    }
    if (choice?.finish_reason) {
      if (!['stop', 'end_turn'].includes(choice.finish_reason)) throw Error(incomplete)
      complete = true
    }
  }
  function dispatch(final) {
    if (!pending) return
    if (!json && pending.trim() === '[DONE]') {
      complete = terminated = true
      pending = ''
      return
    }
    let data
    try {
      data = JSON.parse(pending)
    } catch {
      if (final) throw Error(invalid)
      return // An SSE data field may continue on another line.
    }
    pending = ''
    receive(data)
  }
  function onLine(raw) {
    if (!raw.trim()) return dispatch(true)
    if (!raw.startsWith('data:')) return
    const value = raw.slice(5).trim()
    if (!value) return
    pending += (pending ? '\n' : '') + value
    if (pending.length > limit) throw Error(incomplete)
    // Some compatible endpoints send one JSON line per token, without
    // separating events by an extra newline. Keep those streams immediate.
    if (/[}\]]$/.test(value)) dispatch(false)
  }
  function consume(chunk) {
    if (json) {
      pending += chunk
      if (pending.length > limit) throw Error(incomplete)
      return
    }
    if (!chunk) return
    if (previousCR && chunk.startsWith('\n')) chunk = chunk.slice(1)
    previousCR = chunk.endsWith('\r')
    const pieces = chunk.split(/\r\n?|\n/)
    if (pieces.length > 1) {
      onLine(line + pieces[0])
      line = ''
      for (let i = 1; i < pieces.length - 1 && !terminated; i++) onLine(pieces[i])
    }
    line += pieces.at(-1)
    if (line.length > limit) throw Error(incomplete)
  }
  signal.addEventListener('abort', cancel, { once: true })
  try {
    signal.throwIfAborted()
    while (!terminated) {
      const { value, done } = await reader.read()
      signal.throwIfAborted()
      if (done) {
        eof = true
        break
      }
      consume(decoder.decode(value, { stream: true }))
    }
    if (!terminated) {
      consume(decoder.decode())
      if (line) onLine(line)
      dispatch(true)
      if (json) complete = true
    }
  } finally {
    signal.removeEventListener('abort', cancel)
    if (!eof) cancel()
    reader.releaseLock()
  }
  if (!complete) throw Error(incomplete)
  if (!output.trim()) throw Error(empty)
  return { text: output }
}

module.exports = { readAnswer, empty }
