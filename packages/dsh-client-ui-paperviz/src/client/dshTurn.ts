import type { ISessions, SessionEventLike } from '@deepseek-ai/dsh-api-session-controller/client'

type SessionBinding = NonNullable<ReturnType<ISessions['binding']>>

/** A terminal turn ended by cancellation. Callers must not persist its partial text as success. */
export class DSHRequestCancelledError extends Error {
  constructor() { super('DSH 请求已停止。'); this.name = 'DSHRequestCancelledError' }
}

/**
 * Submit exactly one text prompt and consume only the turn that contains its
 * durable user message. Session logs can contain old events and queue work, so
 * a sequence boundary alone is not sufficient response correlation.
 */
export async function runDSHTextTurn(binding: SessionBinding, prompt: string, onUpdate: (text: string) => void): Promise<string> {
  const beforeSeq = Math.max(-1, ...events(binding).map(event => event.seq))
  const submission = binding.session.beginSubmission({ mode: 'queue', text: prompt, images: [] })
  let targetTurn: number | null = null
  let text = ''
  const seen = new Set<number>()

  let settle: ((value: string) => void) | null = null
  let fail: ((error: Error) => void) | null = null
  const pump = (): void => {
    const after = events(binding).filter(event => event.seq > beforeSeq)
    if (targetTurn === null) targetTurn = turnForPrompt(after, prompt)
    if (targetTurn === null) return
    for (const event of after) {
      if (event.seq <= beforeSeq || seen.has(event.seq) || !belongsToTurn(event, targetTurn)) continue
      seen.add(event.seq)
      const next = assistantText(event)
      if (next === null) continue
      text = event.type === 'assistant/chunk' ? text + next : next
      onUpdate(text)
    }
    const end = after.find(event => event.type === 'turn/end' && event.data.turn === targetTurn)
    if (!end || end.type !== 'turn/end') return
    if (end.data.reason.kind === 'interrupted') fail?.(new DSHRequestCancelledError())
    else settle?.(text)
  }

  const done = new Promise<string>((resolve, reject) => { settle = resolve; fail = reject })
  const unsubscribe = binding.eventSource.subscribe(pump)
  try {
    const result = await binding.session.prompt([{ type: 'text', text: prompt }], 'queue', undefined, submission.requestId)
    if (!result.ok) { submission.abandon(); throw new Error(result.error.message) }
    pump()
    return await done
  } catch (error) {
    submission.abandon()
    throw error
  } finally { unsubscribe() }
}

function events(binding: SessionBinding): SessionEventLike[] {
  return binding.eventSource.getSnapshot().entries.flatMap(entry => entry.type === 'event' ? [entry.event] : [])
}

function turnForPrompt(events: SessionEventLike[], prompt: string): number | null {
  let openTurn: number | null = null
  for (const event of events) {
    if (event.type === 'turn/start') { openTurn = event.data.turn; continue }
    if (event.type === 'user/message' && messageText(event) === prompt) return openTurn
    if (event.type === 'turn/end') openTurn = null
  }
  return null
}

function messageText(event: SessionEventLike): string {
  return event.type === 'user/message' ? event.data.content.flatMap(block => block.type === 'text' ? [block.text] : []).join('') : ''
}

function belongsToTurn(event: SessionEventLike, turn: number): boolean {
  return (event.type === 'assistant/chunk' || event.type === 'assistant/message') && event.data.turn === turn
}

function assistantText(event: SessionEventLike): string | null {
  if (event.type === 'assistant/chunk') return event.data.chunk.type === 'text-delta' ? event.data.chunk.text : null
  if (event.type === 'assistant/message') return event.data.message.content.flatMap(block => block.type === 'text' ? [block.text] : []).join('')
  return null
}
