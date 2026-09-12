import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { TranslationRuntime } from './domain.ts'
import { runDSHTextTurn } from '../client/dshTurn.ts'

/**
 * DSH has no hidden/plugin-only session contract. We therefore create one
 * dedicated, unselected host session per plugin runtime. Translation prompts
 * never enter the Reader assistant's active session or its local transcript.
 */
export function createDSHTextTranslationRuntime(sessions: ISessions): TranslationRuntime {
  let translationSession: SessionId | undefined
  let active: ReturnType<ISessions['binding']> | undefined
  const bindingForTranslation = async () => {
    translationSession ??= await sessions.create()
    const binding = sessions.binding(translationSession)
    if (!binding) throw new Error('DSH 翻译会话尚未就绪，请稍后重试。')
    return binding
  }
  return {
    async translate(request, onUpdate) {
      const binding = await bindingForTranslation()
      active = binding
      try {
        return await runDSHTextTurn(binding, buildTranslationPrompt(request.sourceText), onUpdate)
      } finally { active = undefined }
    },
    async cancel() {
      if (!active) return
      const result = await active.session.cancel()
      if (!result.ok) throw new Error(result.error.message)
    },
  }
}

export function buildTranslationPrompt(sourceText: string): string {
  return `Translate the following academic text into Chinese. Preserve technical terminology, equations, citations, variable names, acronyms, and structure. Return only the translation; do not explain, summarize, or add commentary.\n\n${sourceText.trim()}`
}
