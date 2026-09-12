import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { PaperVizPanelProps } from './slots.ts'
import css from './PaperVizPanel.module.css'
import { PaperVizLibraryController } from '../library/controller.ts'
import { PaperVizLibraryView } from '../library/LibraryView.tsx'
import type { LibraryLoadState } from '../library/domain.ts'
import { nativeLibraryDataSource } from './libraryDataSource.ts'
import { PaperVizReaderView } from '../reader/ReaderView.tsx'
import { nativeReaderDataSource } from './nativeReaderDataSource.ts'

/** A native DSH overlay with no embedded app or Remote dependency. */
export function PaperVizPanel({ useStore, actions }: PaperVizPanelProps) {
  const open = useStore(state => state.open)
  const view = useStore(state => state.view)
  const selectedPaperId = useStore(state => state.selectedPaperId)
  const panelSize = useStore(state => state.panelSize)
  const titleId = useId()
  const close = (): void => { actions.setOpen(false); actions.showLibrary() }
  const controller = useMemo(() => new PaperVizLibraryController(nativeLibraryDataSource), [])
  const [libraryState, setLibraryState] = useState<LibraryLoadState>(controller.state)
  const fileInput = useRef<HTMLInputElement>(null)
  const resizeCleanup = useRef<(() => void) | null>(null)

  const bounds = (): { minWidth: number; minHeight: number; maxWidth: number; maxHeight: number } => ({
    // 30% PDF + 8px splitter + 160px work area + 64px dock, with usable reading margins.
    minWidth: Math.min(720, window.innerWidth - 32),
    minHeight: Math.min(480, window.innerHeight - 32),
    maxWidth: window.innerWidth - 32,
    maxHeight: window.innerHeight - 32,
  })
  const clampSize = (size: { width: number; height: number }): { width: number; height: number } => {
    const limit = bounds()
    return { width: Math.max(limit.minWidth, Math.min(limit.maxWidth, size.width)), height: Math.max(limit.minHeight, Math.min(limit.maxHeight, size.height)) }
  }

  useEffect(() => {
    if (!open) return undefined
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') close()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => { document.removeEventListener('keydown', onKeyDown) }
  }, [open, actions])

  useEffect(() => controller.subscribe(setLibraryState), [controller])

  useEffect(() => {
    if (open) void controller.refresh()
  }, [controller, open])

  useEffect(() => {
    if (!open) return undefined
    const initial = panelSize ?? { width: window.innerWidth * .8, height: window.innerHeight * .8 }
    const next = clampSize(initial)
    if (!panelSize || next.width !== panelSize.width || next.height !== panelSize.height) actions.setPanelSize(next)
    const onViewportResize = (): void => { actions.setPanelSize(clampSize(panelSize ?? next)) }
    window.addEventListener('resize', onViewportResize)
    return () => window.removeEventListener('resize', onViewportResize)
    // panelSize is intentionally session state; opening initializes it once and resize clamps it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => () => { resizeCleanup.current?.() }, [])

  const beginResize = (edge: 'right' | 'bottom' | 'corner') => (event: React.PointerEvent<HTMLDivElement>): void => {
    const panel = event.currentTarget.parentElement
    if (!panel) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    const start = panel.getBoundingClientRect()
    const startX = event.clientX
    const startY = event.clientY
    const update = (move: PointerEvent): void => {
      const width = edge === 'bottom' ? start.width : start.width + move.clientX - startX
      const height = edge === 'right' ? start.height : start.height + move.clientY - startY
      actions.setPanelSize(clampSize({ width, height }))
    }
    const finish = (): void => {
      window.removeEventListener('pointermove', update)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      resizeCleanup.current = null
    }
    document.body.style.cursor = edge === 'corner' ? 'nwse-resize' : edge === 'right' ? 'ew-resize' : 'ns-resize'
    document.body.style.userSelect = 'none'
    window.addEventListener('pointermove', update)
    window.addEventListener('pointerup', finish, { once: true })
    window.addEventListener('pointercancel', finish, { once: true })
    resizeCleanup.current = () => {
      finish()
    }
  }

  const onDialogKeyDown = (event: ReactKeyboardEvent<HTMLElement>): void => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      close()
    }
  }
  const importPdf = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    void nativeLibraryDataSource.importPdf(file).then(() => controller.refresh()).catch(error => {
      window.alert(error instanceof Error ? error.message : '无法导入 PDF。')
    })
  }

  if (!open) return null
  return (
    <section className={css.paperVizRoot} aria-labelledby={titleId} aria-modal="true" role="dialog" onKeyDown={onDialogKeyDown}>
      <div className={css.backdrop} aria-hidden="true" onClick={close} />
      <div className={css.panel} style={panelSize ? { width: `${panelSize.width}px`, height: `${panelSize.height}px` } : undefined}>
        <header className={css.header}>
          <div className={css.brand}>
            <span className={css.brandMark} aria-hidden="true">P</span>
            <h1 id={titleId}>PaperViz</h1>
          </div>
          <button type="button" className={css.close} aria-label="关闭 PaperViz" title="关闭 PaperViz" onClick={close}>×</button>
        </header>
        <main className={`${css.content} ${view === 'reader' ? css.readerContent : ''}`}>
          {view === 'reader' && selectedPaperId
            ? <PaperVizReaderView key={selectedPaperId} paperId={selectedPaperId} dataSource={nativeReaderDataSource} onBack={() => actions.showLibrary()} />
            : <><input ref={fileInput} className={css.fileInput} type="file" accept="application/pdf" onChange={importPdf} /><PaperVizLibraryView state={libraryState} onRefresh={() => { void controller.refresh() }} onOpenPaper={paperId => actions.openPaper(paperId)} onUpload={() => fileInput.current?.click()} /></>}
        </main>
        <div className={`${css.resizeHandle} ${css.resizeRight}`} aria-hidden="true" onPointerDown={beginResize('right')} />
        <div className={`${css.resizeHandle} ${css.resizeBottom}`} aria-hidden="true" onPointerDown={beginResize('bottom')} />
        <div className={`${css.resizeHandle} ${css.resizeCorner}`} aria-hidden="true" onPointerDown={beginResize('corner')} />
      </div>
    </section>
  )
}
