'use strict'
const invalid = '回复格式错误，请检查服务 · Invalid response from the provider.'
const incomplete = '回答中断或超出长度，请重试或缩短选段 · Incomplete result. Retry or shorten the excerpt.'
const empty = '无输出，请检查模型和额度 · No output. Check the model and its usage limits.'
const limit = 16_000_000

// Messages streams end only after a successful stop reason and the
// final message_stop event. Thinking, tool payloads and signatures never
// belong in a reader's translation, transcript or token readout.
function messageReader(append, emit) {
  let stop, block
  const counts = {}
  const valid = (n) => Number.isSafeInteger(n) && n >= 0
  function usage(values) {
    for (const key of [
      'input_tokens',
      'cache_creation_input_tokens',
      'cache_read_input_tokens',
      'output_tokens',
    ])
      if (valid(values?.[key])) counts[key] = values[key]
  }
  function finish() {
    if (block || !['end_turn', 'stop_sequence'].includes(stop)) throw Error(incomplete)
    const input =
      counts.input_tokens +
      (counts.cache_creation_input_tokens || 0) +
      (counts.cache_read_input_tokens || 0)
    const output = counts.output_tokens
    const tokens = {}
    if (valid(input)) tokens.inputTokens = input
    if (valid(output)) tokens.outputTokens = output
    if (valid(input + output)) tokens.totalTokens = input + output
    if (Object.keys(tokens).length) emit({ type: 'usage', usage: tokens })
    return true
  }
  function content(item) {
    if (item?.type === 'text' || item?.type === 'text_delta') {
      if (typeof item.text !== 'string') throw Error(invalid)
      append(item.text)
    }
  }
  return (data, json) => {
    if (json) {
      if (!Array.isArray(data.content)) throw Error(invalid)
      for (const part of data.content) content(part)
      stop = data.stop_reason
      usage(data.usage)
      return finish()
    }
    switch (data.type) {
      case 'message_start':
        usage(data.message?.usage)
        break
      case 'content_block_start':
        if (block || !data.content_block) throw Error(invalid)
        block = { type: data.content_block.type, index: data.index }
        content(data.content_block)
        break
      case 'content_block_delta':
        if (!data.delta || (block && block.index !== data.index)) throw Error(invalid)
        if (!block || block.type === 'text') content(data.delta)
        break
      case 'content_block_stop':
        if (block && block.index !== data.index) throw Error(invalid)
        block = null
        break
      case 'message_delta':
        if (data.delta?.stop_reason) {
          if (stop && stop !== data.delta.stop_reason) throw Error(incomplete)
          stop = data.delta.stop_reason
        }
        usage(data.usage)
        break
      case 'message_stop':
        return finish()
      case 'error':
        throw Error(incomplete)
    }
    return false
  }
}

// JSON responses and event-stream messages share validation. Keep partial
// text on length limits. A malformed provider record must never echo its body.
async function readAnswer(response, signal, emit, protocol = 'openai') {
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
  function append(delta) {
    if (typeof delta === 'string' && delta.length) {
      if (output.length + delta.length > limit) throw Error(incomplete)
      output += delta
      emit({ type: 'delta', text: delta })
    }
  }
  const messages = protocol === 'anthropic' && messageReader(append, emit)
  function receive(data) {
    if (!data || typeof data !== 'object') throw Error(invalid)
    if (data.error) throw Error(incomplete)
    if (messages) {
      if (messages(data, json)) complete = terminated = true
      return
    }
    const choice = data.choices?.[0]
    append(choice?.delta?.content ?? choice?.message?.content)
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
      if (messages) throw Error(incomplete)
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
      const { value, done } = await reader.read().catch(() => {
        signal.throwIfAborted()
        throw Error(incomplete)
      })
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
      if (json && !messages) complete = true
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
