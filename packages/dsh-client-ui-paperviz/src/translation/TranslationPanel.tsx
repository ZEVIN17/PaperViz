import { useEffect, useMemo, useRef, useState } from 'react'
import type { PaperContext } from '../assistant/domain.ts'
import { currentTranslationRuntime } from '../client/translationRuntime.ts'
import css from '../reader/ReaderView.module.css'
import { PaperVizTranslationController } from './controller.ts'
import type { TranslationState } from './domain.ts'
import { nativePageTranslationStore } from './pageStore.ts'

const idle = (): TranslationState => ({ status: 'idle', mode: 'page', result: null, error: null })

/** Page-level bilingual reading plus deliberately ephemeral selected-text translation. */
export function TranslationPanel({ context }: { context: PaperContext }) {
  const controller = useMemo(() => new PaperVizTranslationController(currentTranslationRuntime(), nativePageTranslationStore), [])
  const [state, setState] = useState<TranslationState>(idle)
  const requestTokenRef = useRef(0)
  const mountedRef = useRef(true)
  const runningRef = useRef(false)
  useEffect(() => () => {
    mountedRef.current = false
    requestTokenRef.current += 1
    if (runningRef.current) void controller.cancel().catch(() => undefined)
  }, [controller])
  useEffect(() => {
    requestTokenRef.current += 1
    if (runningRef.current) void controller.cancel().catch(() => undefined)
    runningRef.current = false
    setState(idle())
  }, [context.paperId, context.currentPage, context.currentPageText, controller])
  const translate = (mode: 'selection' | 'page') => {
    const sourceText = mode === 'selection' ? context.selectedText || '' : context.currentPageText || ''
    const token = ++requestTokenRef.current
    const paperId = context.paperId
    const ownsRequest = (): boolean => mountedRef.current && token === requestTokenRef.current
    runningRef.current = true
    void controller.translate({ mode, context, sourceText, targetLanguage: 'zh-CN' }, next => {
      if (!ownsRequest() || next.result && next.result.paperId !== paperId) return
      runningRef.current = next.status === 'running'
      setState(next)
    }, ownsRequest).finally(() => { if (ownsRequest()) runningRef.current = false })
  }
  const current = state.result?.paperId === context.paperId && state.result.page === context.currentPage ? state.result : null
  return <div className={css.featurePanel}>
    <p className={css.eyebrow}>DSH AI · bilingual reading</p><h2>即时翻译</h2>
    <p className={css.contextSummary}>页 {context.currentPage}/{context.totalPages || '—'} · 英文 → 中文</p>
    <div className={css.translationActions}>
      <button type="button" disabled={state.status === 'running' || !context.selectedText} onClick={() => translate('selection')}>翻译所选文本</button>
      <button type="button" disabled={state.status === 'running' || !context.currentPageText} onClick={() => translate('page')}>翻译当前页</button>
      {state.status === 'running' && <button type="button" onClick={() => { void controller.cancel() }}>停止</button>}
    </div>
    {!context.currentPageText && <p className={css.translationHint}>当前 PDF 页尚未提取到可翻译文本。</p>}
    {state.error && <p className={css.pdfError} role="alert">{state.error.code}：{state.error.message}</p>}
    {state.status === 'running' && !current?.translatedText && <p className={css.translationHint}>正在翻译…</p>}
    {current && <section className={css.bilingualResult} aria-live="polite">
      <header><strong>{current.mode === 'selection' ? '所选原文' : `第 ${current.page} 页原文`}</strong><button type="button" disabled={state.status === 'running'} onClick={() => translate(current.mode)}>重新翻译</button></header>
      <p className={css.sourceText}>{current.sourceText}</p>
      <strong>中文译文</strong><p className={css.markdownText}>{current.translatedText || '正在生成…'}</p>
    </section>}
    <section className={css.documentTranslation}>
      <strong>整篇 PDF 翻译</strong><p>保留 pdf2zh 专业服务；当前 Native 资产桥接尚未通过真实验证，因此此路由不会提交任务。</p><span>DOCUMENT_SERVICE_UNAVAILABLE</span>
    </section>
  </div>
}
