import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { Document, Page, pdfjs } from 'react-pdf'
import 'react-pdf/dist/Page/TextLayer.css'
import 'react-pdf/dist/Page/AnnotationLayer.css'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import pdfWorkerSource from 'pdfjs-dist/build/pdf.worker.min.mjs?raw'
import css from './ReaderView.module.css'
import type { NativeHighlight, NormalizedHighlightRect } from '../client/nativeAnnotationDataSource.ts'
import { anchoredScrollTop, arbitrateObservedPage, clampReaderPage, type ProgrammaticScrollGuard, visiblePageFromMetrics } from './contracts.ts'

pdfjs.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([pdfWorkerSource], { type: 'text/javascript' }))

let documentGenerationSequence = 0
function nextDocumentGeneration(): number { documentGenerationSequence += 1; return documentGenerationSequence }

export interface NativePDFViewerProps {
  paperId: string
  pdfUrl: string
  page: number
  zoom: number
  onLoad: (pages: number) => void
  onError: (message: string) => void
  onPageText: (page: number, text: string) => void
  onSelection: (selection: PdfTextSelection | null) => void
  onPageChange: (page: number) => void
  onViewportScroll: (delta: { x: number; y: number }) => void
  highlights: NativeHighlight[]
}

export interface PdfTextSelection {
  text: string
  page: number
  rects: NormalizedHighlightRect[]
  anchor: { x: number; top: number; bottom: number }
}

interface PageSize { width: number; height: number }

function pageOwner(node: Node): HTMLElement | null {
  const element = node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement
  return element?.closest<HTMLElement>('[data-paperviz-page]') ?? null
}

function LazyPdfPage({ documentGeneration, pageNumber, zoom, size, eager, viewportRef, highlights, onPageText }: {
  documentGeneration: number
  pageNumber: number
  zoom: number
  size: PageSize
  eager: boolean
  viewportRef: RefObject<HTMLDivElement | null>
  highlights: NativeHighlight[]
  onPageText: (page: number, text: string) => void
}) {
  const shellRef = useRef<HTMLDivElement>(null)
  const [nearViewport, setNearViewport] = useState(eager)
  useEffect(() => {
    const shell = shellRef.current
    const root = viewportRef.current
    if (!shell || !root || typeof IntersectionObserver === 'undefined') { setNearViewport(true); return }
    const observer = new IntersectionObserver(([entry]) => setNearViewport(Boolean(entry?.isIntersecting)), { root, rootMargin: '1200px 0px' })
    observer.observe(shell)
    return () => observer.disconnect()
  }, [documentGeneration, pageNumber, viewportRef])
  const width = size.width * zoom
  const height = size.height * zoom
  return <div ref={shellRef} className={css.pdfPage} data-paperviz-page={pageNumber} style={{ width, height }}>
    {nearViewport && <Page pageNumber={pageNumber} width={width} renderAnnotationLayer renderTextLayer
      onGetTextSuccess={text => onPageText(pageNumber, text.items.map(item => 'str' in item ? item.str : '').join(' '))}>
      <div className={css.highlightLayer} aria-hidden="true">{highlights.flatMap(highlight => highlight.rects.map((rect, rectIndex) => <i key={`${highlight.id}:${rectIndex}`} className={highlight.type === 'underline' ? css.underline : undefined} style={{ left: `${rect.left * 100}%`, top: `${rect.top * 100}%`, width: `${rect.width * 100}%`, height: `${rect.height * 100}%`, backgroundColor: highlight.type === 'highlight' ? highlight.color : 'transparent', borderBottomColor: highlight.type === 'underline' ? highlight.color : 'transparent' }} />))}</div>
    </Page>}
  </div>
}

export function NativePDFViewer({ paperId, pdfUrl, page, zoom, onLoad, onError, onPageText, onSelection, onPageChange, onViewportScroll, highlights }: NativePDFViewerProps) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const [documentGeneration] = useState(() => nextDocumentGeneration())
  const currentUrlRef = useRef(pdfUrl)
  const disposedRef = useRef(false)
  const pageRef = useRef(page)
  pageRef.current = page
  const [numPages, setNumPages] = useState(0)
  const numPagesRef = useRef(0)
  const [pageSizes, setPageSizes] = useState<Record<number, PageSize>>({})
  const reportedPageRef = useRef<number | null>(null)
  const scrollGuardRef = useRef<ProgrammaticScrollGuard | null>(null)
  const lastScrollRequestRef = useRef<{ generation: number; page: number; zoom: number } | null>(null)
  const lastViewportScrollRef = useRef({ left: 0, top: 0 })
  const scrollFrameRef = useRef<number | null>(null)
  const onPageChangeRef = useRef(onPageChange)
  const onViewportScrollRef = useRef(onViewportScroll)
  useEffect(() => { onPageChangeRef.current = onPageChange }, [onPageChange])
  useEffect(() => { onViewportScrollRef.current = onViewportScroll }, [onViewportScroll])
  useEffect(() => { disposedRef.current = false; return () => { disposedRef.current = true; if (scrollFrameRef.current !== null) cancelAnimationFrame(scrollFrameRef.current) } }, [])
  useLayoutEffect(() => {
    currentUrlRef.current = pdfUrl
    setNumPages(0); numPagesRef.current = 0; setPageSizes({}); reportedPageRef.current = null
    scrollGuardRef.current = null; lastScrollRequestRef.current = null
  }, [documentGeneration, pdfUrl])

  const isCurrentDocument = (generation: number, url: string): boolean => !disposedRef.current && documentGeneration === generation && currentUrlRef.current === url
  const captureSelection = (): void => {
    const selection = window.getSelection()
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null
    const text = selection?.toString().replace(/\s+/g, ' ').trim() || ''
    const startPage = range ? pageOwner(range.startContainer) : null
    const endPage = range ? pageOwner(range.endContainer) : null
    if (!range || text.length < 3 || !startPage || startPage !== endPage) return onSelection(null)
    const bounds = startPage.getBoundingClientRect()
    const rects = [...range.getClientRects()].map(rect => {
      const left = Math.max(bounds.left, rect.left); const top = Math.max(bounds.top, rect.top)
      const right = Math.min(bounds.right, rect.right); const bottom = Math.min(bounds.bottom, rect.bottom)
      return { left: (left - bounds.left) / bounds.width, top: (top - bounds.top) / bounds.height, width: (right - left) / bounds.width, height: (bottom - top) / bounds.height }
    }).filter(rect => rect.width > 0 && rect.height > 0)
    const rangeBounds = range.getBoundingClientRect()
    const selectedPage = Number(startPage.dataset.papervizPage)
    onSelection(rects.length && Number.isInteger(selectedPage) ? { text, page: selectedPage, rects, anchor: { x: rangeBounds.left + rangeBounds.width / 2, top: rangeBounds.top, bottom: rangeBounds.bottom } } : null)
  }

  useLayoutEffect(() => {
    if (!numPages) return
    const target = clampReaderPage(page, numPages)
    const previous = lastScrollRequestRef.current
    const observerOwnsPage = reportedPageRef.current === target && previous?.zoom === zoom && previous.generation === documentGeneration
    if (observerOwnsPage) { lastScrollRequestRef.current = { generation: documentGeneration, page: target, zoom }; return }
    const element = viewportRef.current?.querySelector<HTMLElement>(`[data-paperviz-page="${target}"]`)
    if (!element) return
    scrollGuardRef.current = { page: target, until: performance.now() + 1_200, phase: 'seeking' }
    lastScrollRequestRef.current = { generation: documentGeneration, page: target, zoom }
    const viewport = viewportRef.current
    if (viewport) viewport.scrollTo({ top: element.offsetTop, left: viewport.scrollLeft, behavior: previous ? 'smooth' : 'auto' })
  }, [documentGeneration, numPages, page, zoom])

  const acceptObservedPage = (next: number): void => {
    if (!Number.isInteger(next)) return
    const arbitration = arbitrateObservedPage(next, scrollGuardRef.current, performance.now())
    scrollGuardRef.current = arbitration.guard
    if (arbitration.stabilizePage !== null) reportedPageRef.current = arbitration.stabilizePage
    if (!arbitration.accept || next === reportedPageRef.current) return
    reportedPageRef.current = next
    onPageChangeRef.current(next)
  }

  const pageAtViewport = (): number => {
    const viewport = viewportRef.current
    if (!viewport) return NaN
    const root = viewport.getBoundingClientRect()
    const pages = [...viewport.querySelectorAll<HTMLElement>('[data-paperviz-page]')].map(element => {
      const rect = element.getBoundingClientRect()
      return { page: Number(element.dataset.papervizPage), top: rect.top, bottom: rect.bottom, height: rect.height }
    })
    return visiblePageFromMetrics(pages, { top: root.top, bottom: root.bottom, height: root.height }) ?? NaN
  }

  const handleViewportScroll = (): void => {
    const viewport = viewportRef.current
    if (!viewport) return
    const previous = lastViewportScrollRef.current
    const delta = { x: viewport.scrollLeft - previous.left, y: viewport.scrollTop - previous.top }
    lastViewportScrollRef.current = { left: viewport.scrollLeft, top: viewport.scrollTop }
    if (Math.abs(delta.y) > viewport.clientHeight * .75) scrollGuardRef.current = null
    onViewportScrollRef.current(delta)
    if (scrollFrameRef.current !== null) cancelAnimationFrame(scrollFrameRef.current)
    scrollFrameRef.current = requestAnimationFrame(() => { scrollFrameRef.current = null; acceptObservedPage(pageAtViewport()) })
  }

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport || !numPages || typeof IntersectionObserver === 'undefined') return
    const visibleRatios = new Map<Element, number>()
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => visibleRatios.set(entry.target, entry.isIntersecting ? entry.intersectionRatio : 0))
      const candidates = [...visibleRatios].filter(([, ratio]) => ratio > 0)
      const majority = candidates.filter(([, ratio]) => ratio >= .5).sort((left, right) => right[1] - left[1])[0]
      const rootTop = viewport.getBoundingClientRect().top
      const visible = majority ?? candidates.sort((left, right) => Math.abs(left[0].getBoundingClientRect().top - rootTop) - Math.abs(right[0].getBoundingClientRect().top - rootTop))[0]
      const next = visible ? Number((visible[0] as HTMLElement).dataset.papervizPage) : NaN
      if (!Number.isInteger(next)) return
      acceptObservedPage(next)
    }, { root: viewport, threshold: [0, .5] })
    viewport.querySelectorAll<HTMLElement>('[data-paperviz-page]').forEach(element => observer.observe(element))
    return () => observer.disconnect()
  }, [documentGeneration, numPages, zoom])

  const applyPageSize = async (generation: number, url: string, pageNumber: number, size: PageSize): Promise<void> => {
    if (!isCurrentDocument(generation, url)) return
    const viewport = viewportRef.current
    const anchor = viewport?.querySelector<HTMLElement>(`[data-paperviz-page="${clampReaderPage(pageRef.current, numPagesRef.current)}"]`)
    const anchorBefore = anchor?.offsetTop ?? 0
    setPageSizes(current => ({ ...current, [pageNumber]: size }))
    await new Promise<void>(resolve => requestAnimationFrame(() => {
      if (isCurrentDocument(generation, url) && viewport && anchor) viewport.scrollTop = anchoredScrollTop(viewport.scrollTop, anchorBefore, anchor.offsetTop)
      resolve()
    }))
  }

  const loaded = (document: PDFDocumentProxy, generation: number, url: string): void => {
    if (!isCurrentDocument(generation, url)) return
    numPagesRef.current = document.numPages
    setNumPages(document.numPages)
    onLoad(document.numPages)
    void (async () => {
      for (let index = 0; index < document.numPages; index += 1) {
        if (!isCurrentDocument(generation, url)) return
        const pageNumber = index + 1
        const pdfPage = await document.getPage(pageNumber)
        if (!isCurrentDocument(generation, url)) return
        const viewport = pdfPage.getViewport({ scale: 1 })
        await applyPageSize(generation, url, pageNumber, { width: viewport.width, height: viewport.height })
      }
    })().catch(() => undefined)
  }

  return <div ref={viewportRef} className={css.pdfViewport} onMouseUp={captureSelection} onScroll={handleViewportScroll} onWheel={() => { scrollGuardRef.current = null }} onPointerDown={() => { scrollGuardRef.current = null }}>
    <Document file={pdfUrl} loading={<p className={css.pdfStatus}>正在载入 PDF…</p>} error={<p className={css.pdfError}>PDF 无法载入。</p>}
      onLoadSuccess={document => loaded(document, documentGeneration, pdfUrl)} onLoadError={error => { if (isCurrentDocument(documentGeneration, pdfUrl)) onError(error.message) }}>
      <div className={css.pdfDocument}>{Array.from({ length: numPages }, (_, index) => {
        const pageNumber = index + 1
        const pageHighlights = highlights.filter(highlight => highlight.paperId === paperId && highlight.page === pageNumber)
        return <LazyPdfPage key={`${documentGeneration}:${pageNumber}`} documentGeneration={documentGeneration} pageNumber={pageNumber} zoom={zoom} size={pageSizes[pageNumber] ?? { width: 612, height: 792 }} eager={Math.abs(pageNumber - page) <= 1} viewportRef={viewportRef} highlights={pageHighlights}
          onPageText={(textPage, text) => { if (isCurrentDocument(documentGeneration, pdfUrl)) onPageText(textPage, text) }} />
      })}</div>
    </Document>
  </div>
}
