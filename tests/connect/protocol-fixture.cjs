'use strict'
// A closed-loop protocol fixture. Do not run against an installed agent.
const { createInterface } = require('node:readline')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const flags = process.argv.slice(2)
assert(process.env.PV_FIXTURE_TRACE)
assert(!process.env.OPENAI_API_KEY && !process.env.ANTHROPIC_API_KEY && !process.env.DEEPSEEK_API_KEY)
function trace(value) {
  fs.appendFileSync(process.env.PV_FIXTURE_TRACE, JSON.stringify(value) + '\n')
}
function send(val) {
  process.stdout.write(JSON.stringify(val) + '\n')
}
let select = 'a',
  reasoning = 'standard',
  pending,
  denied = false
const sessionId = 'fixture-session'
const opts = () => [
  {
    id: 'pick',
    category: 'model',
    currentValue: select,
    options: [
      {
        group: 'fixture-models',
        options: [
          { value: 'a', name: 'First' },
          { value: 'b', name: 'Second' },
        ],
      },
    ],
  },
  {
    id: 'power',
    category: 'thought_level',
    currentValue: reasoning,
    options: [{ value: 'standard' }, { value: 'extended' }],
  },
]
function acp() {
  assert(flags.includes('acp'))
  if (!flags.includes('--profile'))
    assert.equal(JSON.parse(process.env.OPENCODE_CONFIG_CONTENT).permission['*'], 'deny')
  function processMessage(m) {
    const { method, params: p, id } = m
    const reply = (result) => send({ jsonrpc: '2.0', id, result })
    const update = (u) =>
      send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update: u } })
    const text = (t) => update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: t } })
    if (method === 'initialize') {
      assert.deepEqual(p.clientCapabilities, {})
      reply({
        protocolVersion: 1,
        agentCapabilities: { promptCapabilities: { image: false }, sessionCapabilities: { close: {} } },
      })
    }
    if (method === 'session/new') {
      assert.deepEqual(p.mcpServers, [])
      assert.equal(fs.realpathSync(p.cwd), fs.realpathSync(process.cwd()))
      assert.equal(fs.readdirSync(p.cwd).length, 0)
      assert.equal(path.basename(p.cwd).startsWith('request-'), true)
      reply({ sessionId, configOptions: opts() })
    }
    if (method === 'session/set_config_option') {
      if (p.configId === 'pick') select = p.value
      if (p.configId === 'power') reasoning = p.value
      reply({ configOptions: opts() })
    }
    if (method === 'session/prompt') {
      const last = p.prompt[0].text.split('\n').at(-1)
      trace({ model: select, effort: reasoning })
      if (last.includes('disconnect')) return process.exit(0)
      if (last.includes('tool')) return update({ sessionUpdate: 'tool_call', toolCallId: 'untrusted' })
      if (last.includes('wait')) return text('wait')
      pending = id
      send({
        jsonrpc: '2.0',
        id: 101,
        method: 'session/request_permission',
        params: {
          sessionId,
          options: [
            { optionId: 'yes', kind: 'allow_always' },
            { optionId: 'no', kind: 'reject_once' },
          ],
        },
      })
      send({
        jsonrpc: '2.0',
        id: 102,
        method: 'fs/read_text_file',
        params: { sessionId, path: '/synthetic/no-file' },
      })
    }
    if (id === 101) denied = m.result.outcome.optionId === 'no'
    if (id === 102) {
      assert(denied && m.error.code === -32601)
      trace('denied')
      text('Only ')
      text('text')
      send({
        jsonrpc: '2.0',
        id: pending,
        result: { stopReason: 'end_turn', usage: { inputTokens: 9, outputTokens: 3, totalTokens: 12 } },
      })
    }
    if (method === 'session/cancel') trace('cancelled')
    if (method === 'session/close') {
      trace('closed')
      reply({})
    }
  }
  return processMessage
}
function claude() {
  const index = flags.indexOf('--tools')
  assert(index >= 0 && flags[index + 1] === '')
  for (const flag of [
    '--safe-mode',
    '--restricted',
    '--strict-mcp-config',
    '--no-session-persistence',
    'dontAsk',
  ])
    assert(flags.includes(flag))
  return (m) => {
    if (m.type === 'control_request' && m.request.subtype === 'initialize') {
      send({
        type: 'control_response',
        response: {
          subtype: 'success',
          request_id: m.request_id,
          response: {
            models: [
              {
                value: 'alias',
                displayName: 'Alias',
                supportsEffort: true,
                supportedEffortLevels: ['standard', 'extended'],
              },
            ],
          },
        },
      })
    }
    if (m.type === 'user') {
      assert.equal(flags[flags.indexOf('--model') + 1], 'alias')
      assert.equal(flags[flags.indexOf('--effort') + 1], 'extended')
      send({ type: 'control_request', request_id: 'refuse', request: { subtype: 'can_use_tool' } })
    }
    if (m.type === 'control_response') {
      assert.equal(m.response.subtype, 'error')
      trace('denied')
      send({
        type: 'stream_event',
        event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Closed loop' } },
      })
      send({
        type: 'result',
        subtype: 'success',
        result: 'Closed loop',
        usage: { input_tokens: 1, output_tokens: 2 },
      })
    }
  }
}
const handle = flags.includes('acp') ? acp() : claude()
createInterface({ input: process.stdin }).on('line', (line) => handle(JSON.parse(line)))
