import type { PaperContext } from '../assistant/domain.ts'

export type TranslationMode = 'selection' | 'page' | 'document'
export type TranslationStatus = 'idle' | 'running' | 'success' | 'error' | 'cancelled'
export type TranslationErrorCode = 'NO_TEXT' | 'AI_UNAVAILABLE' | 'TRANSLATION_FAILED' | 'DOCUMENT_SERVICE_UNAVAILABLE' | 'DOCUMENT_QUEUE_FAILED' | 'DOCUMENT_CANCELLED' | 'ARTIFACT_FAILED'

export interface TranslationRequest {
  mode: 'selection' | 'page'
  context: PaperContext
  sourceText: string
  targetLanguage: 'zh-CN'
}

export interface TranslationResult {
  paperId: string
  page: number
  sourceHash: string
  sourceText: string
  translatedText: string
  targetLanguage: 'zh-CN'
  mode: 'selection' | 'page'
  createdAt: string
}

export interface TranslationRuntime {
  translate: (request: TranslationRequest, onUpdate: (text: string) => void) => Promise<string>
  cancel: () => Promise<void>
}

/** A deliberate boundary, not an HTTP implementation: the specialist service remains a gated port. */
export interface DocumentTranslationRuntime {
  submit: (paperId: string) => Promise<never>
  cancel: (paperId: string) => Promise<never>
}

export interface TranslationState {
  status: TranslationStatus
  mode: TranslationMode
  result: TranslationResult | null
  error: { code: TranslationErrorCode; message: string } | null
}
