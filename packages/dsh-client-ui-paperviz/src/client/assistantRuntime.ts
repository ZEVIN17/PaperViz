import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import { createDSHAssistantRuntime, type AssistantRuntime } from '../assistant/index.ts'

let runtime: AssistantRuntime | null = null

/** Client bundle lifecycle owns this tiny bridge; the Reader stays DSH-agnostic. */
export function configureAssistantRuntime(sessions: ISessions): void { runtime = createDSHAssistantRuntime(sessions) }
export function currentAssistantRuntime(): AssistantRuntime | null { return runtime }
