import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import css from './ReaderView.module.css'

export function ResizableSplitter({ left, right, dock }: { left: ReactNode; right: ReactNode; dock: ReactNode }) {
  const rootRef = useRef<HTMLDivElement>(null)
  const draggingRef = useRef(false)
  const stopDragRef = useRef<(() => void) | null>(null)
  const [leftPercent, setLeftPercent] = useState(54)
  const [dragging, setDragging] = useState(false)

  useEffect(() => () => { stopDragRef.current?.() }, [])

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>): void => {
    event.currentTarget.setPointerCapture(event.pointerId)
    draggingRef.current = true
    setDragging(true)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    const move = (moveEvent: PointerEvent): void => {
      if (!draggingRef.current || !rootRef.current) return
      const rect = rootRef.current.getBoundingClientRect()
      setLeftPercent(Math.max(30, Math.min(70, ((moveEvent.clientX - rect.left) / rect.width) * 100)))
    }
    const finish = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      draggingRef.current = false
      setDragging(false)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      stopDragRef.current = null
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish, { once: true })
    window.addEventListener('pointercancel', finish, { once: true })
    stopDragRef.current = finish
  }

  return <div ref={rootRef} className={css.splitter} data-dragging={dragging || undefined}>
    <section className={css.pdfPane} style={{ flexBasis: `${leftPercent}%` }}>{left}</section>
    <div className={css.splitHandle} role="separator" aria-label="调整 PDF 与阅读工作区的宽度" aria-orientation="vertical" tabIndex={0}
      onPointerDown={onPointerDown} />
    <section className={css.workspacePane}>{right}</section>
    <aside className={css.featureDock}>{dock}</aside>
  </div>
}
