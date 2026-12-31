'use strict'
// Explicit opt-in only. This spends ChatGPT/Codex usage on short, synthetic excerpts.
// Never use a paid API key, an external library, or pre-existing reader settings.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { create } = require('../../desktop/connect/index.cjs')
const { execFileSync } = require('node:child_process')
const { findCodex } = require('../../desktop/connect/codex.cjs')
async function main() {
  if (!process.argv.includes('--chatgpt')) throw new Error('Requires explicit --chatgpt')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paperviz-live-'))
  const runs = []
  const report = {
    recordedAt: new Date().toISOString(),
    cli: execFileSync(findCodex(), ['--version'], { encoding: 'utf8' }).trim(),
    runs,
  }
  let current, client
  function session() {
    return create({ dir: root, electron: {}, send: (event) => current?.(event) })
  }
  const invoke = (op, data) => client.invoke('connect.' + op, data)
  const test = async () => {
    const { detail } = await invoke('test', { provider: 'codex' })
    assert.equal(detail, 'Codex · chatgpt', 'Live tests require a ChatGPT session. No API key usage.')
    report.login = detail
  }
  async function ask(input, stop = false) {
    const start = performance.now()
    const run = { id: input.id, deltaCount: 0, answer: '' }
    runs.push(run)
    const result = await new Promise((resolve, reject) => {
      current = (event) => {
        if (event.id !== input.id) return
        if (event.type === 'model') run.model = event.model
        if (event.type === 'usage') run.usage = event.usage
        if (event.type === 'delta') {
          if (!run.deltaCount) run.firstDeltaMs = Math.round(performance.now() - start)
          run.deltaCount++
          run.answer += event.text
          if (stop && run.deltaCount === 1) invoke('stop', { id: input.id }).catch(reject)
        }
        if (event.type === 'error') {
          if (stop && event.cancelled) {
            run.cancelled = true
            resolve(event)
          } else reject(new Error(event.text))
        }
        if (event.type === 'done') resolve(event)
      }
      invoke('ask', { lang: 'en', ...input }).catch(reject)
    })
    run.wallMs = Math.round(performance.now() - start)
    current = null
    console.log(JSON.stringify(run))
    return { answer: run.answer, threadId: result.threadId }
  }
  try {
    client = session()
    await test()
    const menu = await invoke('models', { provider: 'codex' })
    assert.equal(menu.identity, 'chatgpt')
    const selected =
      menu.items.find((m) => m.default && m.effort?.includes('low')) ||
      menu.items.find((m) => m.effort?.includes('low'))
    assert(selected, 'Expected a visible model with low reasoning effort')
    const choice = { enabled: true, model: selected.id, effort: 'low' }
    report.choice = choice
    await invoke('save', { linked: true, choices: { codex: choice } })
    const source =
      '[p. 8] Control accuracy: 71%. Adding both the gate and the reranker reached 79%. The combined change was tested, but the gate alone was never evaluated.'
    const first = {
      id: 'source',
      question:
        'By how many percentage points did the combined score increase? Cite the source page. One sentence.',
      context: source,
    }
    const a = await ask(first)
    assert.equal(runs[0].model, choice.model)
    assert.match(a.answer, /(?:8|eight)[ -]*(?:percentage[ -]*)?points?/i)
    assert.match(a.answer, /\[p\.\s*8\]/i)
    const history = [
      { role: 'user', content: first.question },
      { role: 'assistant', content: a.answer },
    ]
    const b = await ask({
      id: 'follow-up',
      question: 'Can we attribute this to the gate alone? Explain in one sentence.',
      threadId: a.threadId,
      history,
      context: '',
    })
    assert.equal(a.threadId, b.threadId)
    assert.match(b.answer, /no|cannot|not|insufficient|unmeasured|unknown|impossible/i)
    await ask(
      {
        id: 'stop',
        question:
          'List twenty different ways to test the contribution of each module. Use complete sentences.',
        context: source,
      },
      true,
    )
    assert.ok(runs.at(-1).cancelled)
    await invoke('disconnect', { provider: 'codex' })
    await assert.rejects(() => invoke('ask', first), /Allow Codex/)
    report.revoked = true
    await invoke('save', { linked: true, choices: { codex: choice } })
    client.close()
    client = session()
    const restored = await invoke('status')
    assert.equal(restored.linked, true)
    assert.deepEqual(restored.choices.codex, choice)
    report.restored = true
    await test()
    const c = await ask({
      id: 'restart',
      question: 'Repeat the earlier percentage-point difference in one sentence.',
      history,
      threadId: b.threadId,
      context: '',
    })
    assert.notEqual(c.threadId, b.threadId)
    assert.match(c.answer, /8|eight/i)
    const start = performance.now()
    const zh = await invoke('translate', {
      id: 'translate',
      text: source,
      lang: 'zh',
      glossary: 'reranker = 重排器',
    })
    runs.push({ id: 'translate', wallMs: Math.round(performance.now() - start), answer: zh })
    assert.match(zh, /71%/)
    assert.match(zh, /79%/)
    assert.match(zh, /重排器/)
    report.passed = true
  } finally {
    client?.close()
    fs.rmSync(root, { recursive: true, force: true })
    if (report.passed)
      fs.writeFileSync(
        path.join(__dirname, '../../docs/connect/live.json'),
        JSON.stringify(report, null, 2) + '\n',
      )
  }
}
main().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
