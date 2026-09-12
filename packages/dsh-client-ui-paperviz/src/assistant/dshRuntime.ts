import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type { AssistantRuntime } from './domain.ts'
import { buildPaperPrompt } from './PaperContextBuilder.ts'
import { runDSHTextTurn } from '../client/dshTurn.ts'

/**
 * A thin adapter over the official DSH session contract. It owns neither model,
 * provider, credentials, persistence nor an external transport.
 */
export function createDSHAssistantRuntime(sessions: ISessions): AssistantRuntime {
  let active: ReturnType<ISessions['binding']> | undefined
  return {
    async ask(context, question, onUpdate) {
      const sessionId = sessions.list.getSnapshot().current
      if (!sessionId) throw new Error('DSH 中没有可用会话。请先在 DSH 创建或打开一个会话。')
      const binding = sessions.binding(sessionId)
      if (!binding) throw new Error('DSH 会话尚未就绪，请稍后重试。')
      active = binding
      try {
        return await runDSHTextTurn(binding, buildPaperPrompt(context, question), onUpdate)
      } finally {
        active = undefined
      }
    },
    async cancel() {
      if (!active) return
      const result = await active.session.cancel()
      if (!result.ok) throw new Error(result.error.message)
    },
  }
}
