import type { TranslationRequest, TranslationResult, TranslationRuntime, TranslationState } from './domain.ts'
import { DSHRequestCancelledError } from '../client/dshTurn.ts'

export class PaperVizTranslationController {
  private cache = new Map<string, TranslationResult>()
  private readonly runtime: TranslationRuntime | null
  private readonly pages: {
    get: (paperId: string, page: number, sourceHash: string) => Promise<TranslationResult | null>
    save: (result: TranslationResult) => Promise<void>
  }
  constructor(runtime: TranslationRuntime | null, pages: {
    get: (paperId: string, page: number, sourceHash: string) => Promise<TranslationResult | null>
    save: (result: TranslationResult) => Promise<void>
  }) { this.runtime = runtime; this.pages = pages }

  async translate(request: TranslationRequest, update: (state: TranslationState) => void, isCurrent: () => boolean = () => true): Promise<void> {
    const emit = (state: TranslationState): void => { if (isCurrent()) update(state) }
    const sourceText = request.sourceText.replace(/\s+/g, ' ').trim()
    if (!sourceText) return emit({ status: 'error', mode: request.mode, result: null, error: { code: 'NO_TEXT', message: '此页没有可翻译的文本。' } })
    if (!this.runtime) return emit({ status: 'error', mode: request.mode, result: null, error: { code: 'AI_UNAVAILABLE', message: 'DSH 翻译会话未就绪。' } })
    const sourceHash = hash(sourceText)
    const key = `${request.context.paperId}:${request.context.currentPage}:${sourceHash}:${request.targetLanguage}:${request.mode}`
    let cached: TranslationResult | null | undefined
    try { cached = request.mode === 'page' ? await this.pages.get(request.context.paperId, request.context.currentPage, sourceHash) : this.cache.get(key) }
    catch (error) { return emit({ status: 'error', mode: request.mode, result: null, error: { code: 'TRANSLATION_FAILED', message: error instanceof Error ? error.message : '无法读取翻译缓存。' } }) }
    if (!isCurrent()) return
    if (cached) return emit({ status: 'success', mode: request.mode, result: cached, error: null })
    emit({ status: 'running', mode: request.mode, result: null, error: null })
    let partial = ''
    try {
      const final = await this.runtime.translate({ ...request, sourceText }, text => { partial = text; emit({ status: 'running', mode: request.mode, result: resultFor(request, sourceText, sourceHash, text), error: null }) })
      if (!isCurrent()) return
      const result = resultFor(request, sourceText, sourceHash, final || partial)
      if (request.mode === 'page') await this.pages.save(result)
      else this.cache.set(key, result)
      emit({ status: 'success', mode: request.mode, result, error: null })
    } catch (error) {
      if (error instanceof DSHRequestCancelledError) return emit({ status: 'cancelled', mode: request.mode, result: null, error: { code: 'DOCUMENT_CANCELLED', message: error.message } })
      emit({ status: 'error', mode: request.mode, result: null, error: { code: 'TRANSLATION_FAILED', message: error instanceof Error ? error.message : '翻译请求失败。' } })
    }
  }
  async cancel(): Promise<void> { await this.runtime?.cancel() }
}

function resultFor(request: TranslationRequest, sourceText: string, sourceHash: string, translatedText: string): TranslationResult {
  return { paperId: request.context.paperId, page: request.context.currentPage, sourceHash, sourceText, translatedText, targetLanguage: request.targetLanguage, mode: request.mode, createdAt: new Date().toISOString() }
}

/** Non-cryptographic cache key: source text remains persisted and is rechecked by equality in the host record. */
export function hash(input: string): string { let value = 2166136261; for (let i = 0; i < input.length; i++) value = Math.imul(value ^ input.charCodeAt(i), 16777619); return (value >>> 0).toString(16) }
