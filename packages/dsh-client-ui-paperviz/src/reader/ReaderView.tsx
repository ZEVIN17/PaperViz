import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import type { ReaderDataSource, ReaderLoadState, ReaderPosition } from './domain.ts'
import { PaperVizReaderController } from './controller.ts'
import { NativePDFViewer } from './PDFViewer.tsx'
import { ResizableSplitter } from './ResizableSplitter.tsx'
import { FeatureDock, FeaturePanelHost, type ReaderFeature } from './FeaturePanelHost.tsx'
import { buildPaperContext } from '../assistant/index.ts'
import { nativeAnnotationDataSource, type NativeHighlight } from '../client/nativeAnnotationDataSource.ts'
import type { PdfTextSelection } from './PDFViewer.tsx'
import type { NoteQuote } from './NotesPanel.tsx'
import { annotationReconciliationError, clampReaderPage, clampReaderZoom, copyWithFallback, LatestRequestGate, mutationFailureCount, overlapsPageSelection, ownsDocumentOperation, placeSelectionToolbar, READER_MAX_ZOOM, READER_MIN_ZOOM, READER_ZOOM_STEP, shiftToolbarAnchorForScroll } from './contracts.ts'
import css from './ReaderView.module.css'

export function PaperVizReaderView({ paperId, dataSource, onBack }: { paperId: string; dataSource: ReaderDataSource; onBack: () => void }) {
  const controller = useMemo(() => new PaperVizReaderController(dataSource, paperId), [dataSource, paperId])
  const [state, setState] = useState<ReaderLoadState>(controller.state)
  const [pages, setPages] = useState(0)
  const [pdfError, setPdfError] = useState<string | null>(null)
  const [pageTextByPage, setPageTextByPage] = useState<Record<number, string>>({})
  const [selection, setSelection] = useState<PdfTextSelection | null>(null)
  const [highlights, setHighlights] = useState<NativeHighlight[]>([])
  const [annotationError, setAnnotationError] = useState<string | null>(null)
  const [annotationBusy, setAnnotationBusy] = useState(false)
  const [highlightTruthReady, setHighlightTruthReady] = useState(false)
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null)
  const [toolbarPlacement, setToolbarPlacement] = useState<{ left: number; top: number; below: boolean; arrowLeft: number } | null>(null)
  const [quoteForNote, setQuoteForNote] = useState<NoteQuote | null>(null)
  const [activeFeature, setActiveFeature] = useState<ReaderFeature>('translation')
  const pdfSurfaceRef = useRef<HTMLDivElement>(null)
  const toolbarRef = useRef<HTMLDivElement>(null)
  const highlightGenerationRef = useRef(0)
  const highlightRequestsRef = useRef(new LatestRequestGate())
  const activePaperRef = useRef<string | null>(null)

  const reloadHighlightTruth = async (identity: { generation: number; paperId: string }): Promise<{ ok: boolean; error: string | null }> => {
    const requestToken = highlightRequestsRef.current.begin()
    const ownsReader = (): boolean => ownsDocumentOperation(identity, { generation: highlightGenerationRef.current, paperId: activePaperRef.current ?? '' })
    if (ownsReader()) setHighlightTruthReady(false)
    try {
      const items = await nativeAnnotationDataSource.listHighlights(identity.paperId)
      if (!ownsReader() || !highlightRequestsRef.current.owns(requestToken)) return { ok: false, error: null }
      setHighlights(items.filter(item => item.paperId === identity.paperId))
      setHighlightTruthReady(true)
      return { ok: true, error: null }
    } catch (error) {
      const message = error instanceof Error ? error.message : '无法载入标注。'
      if (ownsReader() && highlightRequestsRef.current.owns(requestToken)) setHighlightTruthReady(false)
      return { ok: false, error: message }
    }
  }

  useEffect(() => {
    highlightGenerationRef.current += 1
    highlightRequestsRef.current.invalidate()
    activePaperRef.current = null
    setState({ kind: 'loading' }); setPages(0); setPdfError(null); setPageTextByPage({}); setSelection(null)
    setHighlights([]); setHighlightTruthReady(false); setAnnotationError(null); setAnnotationBusy(false); setQuoteForNote(null); setActiveFeature('translation')
    window.getSelection()?.removeAllRanges()
    const unsubscribe = controller.subscribe(setState)
    void controller.load()
    return () => { highlightGenerationRef.current += 1; highlightRequestsRef.current.invalidate(); activePaperRef.current = null; unsubscribe() }
  }, [controller])
  useEffect(() => {
    setSelection(null); setToolbarPlacement(null); window.getSelection()?.removeAllRanges()
  }, [state.kind === 'ready' ? state.paper.id : null, state.kind === 'ready' ? state.position.page : null, state.kind === 'ready' ? state.position.zoom : null])
  useEffect(() => {
    if (state.kind !== 'ready') return
    const paperIdForRequest = state.paper.id
    const generation = ++highlightGenerationRef.current
    activePaperRef.current = paperIdForRequest
    setHighlights([])
    setHighlightTruthReady(false)
    let disposed = false
    void reloadHighlightTruth({ generation, paperId: paperIdForRequest }).then(result => {
      if (!disposed && !result.ok && result.error && generation === highlightGenerationRef.current) setAnnotationError(`无法载入标注：${result.error}`)
    })
    return () => { disposed = true; highlightRequestsRef.current.invalidate() }
  }, [state.kind === 'ready' ? state.paper.id : null])
  useEffect(() => {
    if (state.kind === 'ready') void nativeAnnotationDataSource.recordOpened(state.paper.id, state.position.page, state.position.zoom).catch(() => undefined)
    // Reader opens are product events, separate from subsequent position saves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.kind === 'ready' ? state.paper.id : null])
  const dismissSelection = (): void => { setSelection(null); window.getSelection()?.removeAllRanges() }
  useEffect(() => {
    const dismissOnEscape = (event: KeyboardEvent): void => { if (event.key === 'Escape') dismissSelection() }
    window.addEventListener('keydown', dismissOnEscape)
    return () => window.removeEventListener('keydown', dismissOnEscape)
  }, [])
  useEffect(() => {
    if (!selection) return
    const timers = new Set<number>()
    const dismissOutside = (event: MouseEvent): void => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (toolbarRef.current?.contains(target)) return
      if (pdfSurfaceRef.current?.contains(target)) {
        const timer = window.setTimeout(() => {
          timers.delete(timer)
          const browserSelection = window.getSelection()
          if (!browserSelection || browserSelection.isCollapsed) dismissSelection()
        }, 200)
        timers.add(timer)
        return
      }
      dismissSelection()
    }
    document.addEventListener('mousedown', dismissOutside)
    return () => { document.removeEventListener('mousedown', dismissOutside); timers.forEach(timer => window.clearTimeout(timer)) }
  }, [selection])
  useEffect(() => {
    if (!copyFeedback) return
    const timer = window.setTimeout(() => setCopyFeedback(null), 1_500)
    return () => window.clearTimeout(timer)
  }, [copyFeedback])
  useLayoutEffect(() => {
    if (!selection) { setToolbarPlacement(null); return }
    const reposition = (): void => {
      const pane = pdfSurfaceRef.current?.getBoundingClientRect()
      const toolbar = toolbarRef.current?.getBoundingClientRect()
      if (!pane || !toolbar) return
      const next = placeSelectionToolbar(selection.anchor, pane, toolbar)
      setToolbarPlacement(current => current?.left === next.left && current.top === next.top && current.below === next.below && current.arrowLeft === next.arrowLeft ? current : next)
    }
    const frame = requestAnimationFrame(reposition)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(reposition)
    if (pdfSurfaceRef.current) observer?.observe(pdfSurfaceRef.current)
    if (toolbarRef.current) observer?.observe(toolbarRef.current)
    window.addEventListener('resize', reposition)
    return () => { cancelAnimationFrame(frame); observer?.disconnect(); window.removeEventListener('resize', reposition) }
  }, [selection])
  const updatePosition = (update: Partial<ReaderPosition>): void => {
    if (state.kind !== 'ready') return
    void controller.savePosition({ ...state.position, ...update }).catch(() => undefined)
  }
  if (state.kind === 'loading' || (state.kind === 'ready' && state.paper.id !== paperId)) return <div className={css.readerState}>正在打开论文…</div>
  if (state.kind === 'error') return <div className={css.readerState} role="alert"><p>{state.message}</p><button type="button" onClick={onBack}>返回书架</button></div>
  const { paper, position } = state
  const paperContext = buildPaperContext({ paperId: paper.id, title: paper.title, currentPage: position.page, totalPages: pages, currentPageText: pageTextByPage[position.page] ?? null, selectedText: selection?.text ?? null, zoom: position.zoom })
  const overlapsSelection = (highlight: NativeHighlight): boolean => {
    if (!selection) return false
    return overlapsPageSelection(highlight, { paperId: paper.id, page: selection.page, rects: selection.rects })
  }
  const createHighlight = (type: 'highlight' | 'underline', color: string): void => {
    if (!selection || annotationBusy || !highlightTruthReady) return
    const selected = selection
    const identity = { generation: highlightGenerationRef.current, paperId: paper.id }
    const existing = highlights.find(highlight => highlight.type === type && highlight.color === color && overlapsSelection(highlight))
    setAnnotationBusy(true); setAnnotationError(null)
    void (async () => {
      let actionError: string | null = null
      try {
        if (existing) await nativeAnnotationDataSource.deleteHighlight(existing.id)
        else await nativeAnnotationDataSource.createHighlight({ paperId: paper.id, page: selected.page, text: selected.text, rects: selected.rects, color, type, annotation: '' })
      } catch (error) {
        actionError = error instanceof Error ? error.message : '标注保存失败。'
      }
      const reload = await reloadHighlightTruth(identity)
      if (!ownsDocumentOperation(identity, { generation: highlightGenerationRef.current, paperId: activePaperRef.current ?? '' })) return
      const message = annotationReconciliationError(actionError, reload.error)
      setAnnotationError(message)
      if (!message && reload.ok) dismissSelection()
      setAnnotationBusy(false)
    })()
  }
  const eraseSelection = (): void => {
    if (!selection || annotationBusy || !highlightTruthReady) return
    const matches = highlights.filter(overlapsSelection)
    const identity = { generation: highlightGenerationRef.current, paperId: paper.id }
    setAnnotationBusy(true); setAnnotationError(null)
    void (async () => {
      const results = await Promise.allSettled(matches.map(highlight => nativeAnnotationDataSource.deleteHighlight(highlight.id)))
      const failures = mutationFailureCount(results)
      const reload = await reloadHighlightTruth(identity)
      if (!ownsDocumentOperation(identity, { generation: highlightGenerationRef.current, paperId: activePaperRef.current ?? '' })) return
      const actionError = failures ? `有 ${failures} 条标注删除失败` : null
      const message = annotationReconciliationError(actionError, reload.error)
      setAnnotationError(message)
      if (!message && reload.ok) dismissSelection()
      setAnnotationBusy(false)
    })().catch(error => {
      if (ownsDocumentOperation(identity, { generation: highlightGenerationRef.current, paperId: activePaperRef.current ?? '' })) { setAnnotationError(error instanceof Error ? error.message : '标注删除失败。'); setAnnotationBusy(false) }
    })
  }
  const copySelection = (): void => {
    if (!selection) return
    const text = selection.text
    const copy = async (): Promise<void> => {
      const copied = await copyWithFallback(
        navigator.clipboard?.writeText ? () => navigator.clipboard.writeText(text) : async () => { throw new Error('Clipboard API unavailable') },
        () => {
          const area = document.createElement('textarea')
          area.value = text; area.style.position = 'fixed'; area.style.opacity = '0'
          document.body.append(area); area.select()
          try { return document.execCommand('copy') } finally { area.remove() }
        },
      )
      if (copied) { setCopyFeedback('已复制到剪贴板'); dismissSelection() }
      else setAnnotationError('复制失败，请重试。')
    }
    void copy().catch(() => setAnnotationError('复制失败，请重试。'))
  }
  const quoteSelection = (): void => { if (selection) { setQuoteForNote({ text: selection.text, page: selection.page }); setActiveFeature('notes'); dismissSelection() } }
  const handlePdfLoad = (totalPages: number): void => {
    setPages(totalPages)
    const restoredPage = clampReaderPage(position.page, totalPages)
    if (restoredPage !== position.page) updatePosition({ page: restoredPage })
  }
  const handlePageText = (textPage: number, text: string): void => {
    setPageTextByPage(current => current[textPage] === text ? current : { ...current, [textPage]: text })
  }
  const toolbarDisabled = annotationBusy || !highlightTruthReady
  const toolbarStyle = toolbarPlacement ? {
    left: toolbarPlacement.left,
    top: toolbarPlacement.top,
    visibility: 'visible',
    '--pv-selection-arrow-left': `${toolbarPlacement.arrowLeft}px`,
  } as CSSProperties : { visibility: 'hidden' } as CSSProperties
  return <section className={css.reader} aria-label={`阅读：${paper.title}`}>
    <header className={css.readerToolbar}><button type="button" onClick={onBack}>← 返回书架</button><h2>{paper.title}</h2><div className={css.controls}><button type="button" aria-label="上一页" disabled={position.page <= 1} onClick={() => updatePosition({ page: position.page - 1 })}>‹</button><span>{position.page} / {pages || '—'}</span><button type="button" aria-label="下一页" disabled={!pages || position.page >= pages} onClick={() => updatePosition({ page: position.page + 1 })}>›</button><button type="button" aria-label="缩小" disabled={position.zoom <= READER_MIN_ZOOM} onClick={() => updatePosition({ zoom: clampReaderZoom(position.zoom - READER_ZOOM_STEP) })}>−</button><span>{Math.round(position.zoom * 100)}%</span><button type="button" aria-label="放大" disabled={position.zoom >= READER_MAX_ZOOM} onClick={() => updatePosition({ zoom: clampReaderZoom(position.zoom + READER_ZOOM_STEP) })}>+</button></div></header>
    <ResizableSplitter left={<div ref={pdfSurfaceRef} className={css.pdfSurface}>
      {pdfError && <p className={css.pdfError} role="alert">PDF 载入失败：{pdfError}</p>}
      {annotationError && <div className={css.annotationError} role="alert"><span>{annotationError}</span><button type="button" onClick={() => setAnnotationError(null)}>关闭</button></div>}
      <NativePDFViewer key={`${paper.id}:${paper.pdfUrl}`} paperId={paper.id} pdfUrl={paper.pdfUrl} page={position.page} zoom={position.zoom} onLoad={handlePdfLoad} onError={setPdfError} onPageText={handlePageText} onSelection={setSelection} onPageChange={nextPage => updatePosition({ page: nextPage })} onViewportScroll={delta => setSelection(current => current ? { ...current, anchor: shiftToolbarAnchorForScroll(current.anchor, delta) } : current)} highlights={highlights.filter(highlight => highlight.paperId === paper.id)} />
      {selection && <div ref={toolbarRef} className={css.selectionActions} data-below={toolbarPlacement?.below ?? false} style={toolbarStyle} role="toolbar" aria-label="选中文本操作" aria-busy={annotationBusy}>
        <button disabled={toolbarDisabled} type="button" className={css.colorButton} style={{ backgroundColor: '#ffeb3b' }} aria-label="黄色高亮" title="高亮（黄）" onClick={() => createHighlight('highlight', '#ffeb3b')} />
        <button disabled={toolbarDisabled} type="button" className={css.colorButton} style={{ backgroundColor: '#ff1744' }} aria-label="红色高亮" title="高亮（红）" onClick={() => createHighlight('highlight', '#ff1744')} />
        <button disabled={toolbarDisabled} type="button" className={css.colorButton} style={{ backgroundColor: '#00e5ff' }} aria-label="蓝色高亮" title="高亮（蓝）" onClick={() => createHighlight('highlight', '#00e5ff')} />
        <button disabled={toolbarDisabled} type="button" title="下划线" onClick={() => createHighlight('underline', '#ff1744')}>下划线</button>
        <button disabled={toolbarDisabled} type="button" title="橡皮擦（清除本页选区标注）" onClick={eraseSelection}>橡皮擦</button>
        <button disabled={annotationBusy} type="button" title="引用到笔记" onClick={quoteSelection}>引用</button>
        <button disabled={annotationBusy} type="button" title="复制" onClick={copySelection}>复制</button>
        <button disabled={annotationBusy} type="button" className={css.quietButton} title="关闭" aria-label="关闭选中文本操作" onClick={dismissSelection}>×</button>
      </div>}
      {copyFeedback && <div className={css.copyToast} role="status">{copyFeedback}</div>}
    </div>} right={<FeaturePanelHost paperContext={paperContext} active={activeFeature} quote={quoteForNote} onQuoteConsumed={() => setQuoteForNote(null)} />} dock={<FeatureDock active={activeFeature} onChange={setActiveFeature} />} />
  </section>
}
