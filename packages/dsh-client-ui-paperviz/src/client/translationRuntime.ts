import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import { createDSHTextTranslationRuntime, type TranslationRuntime } from '../translation/index.ts'

let runtime: TranslationRuntime | null = null

/** Separate from the reading-assistant adapter so the two product domains never share a session. */
export function configureTranslationRuntime(sessions: ISessions): void { runtime = createDSHTextTranslationRuntime(sessions) }
export function currentTranslationRuntime(): TranslationRuntime | null { return runtime }
