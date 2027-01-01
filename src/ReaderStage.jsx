import React, { useCallback, useLayoutEffect, useState } from 'react'
import { Btn, useApp } from './ui'

export const loadReader = () => import('./Reader')

// A PDF.js document can be ready several frames before its first canvas and
// selectable text. Keep the actual desk under the reader until that layout
// commit. Never snapshot a user's screen or leave another reader mounted.
export default function ReaderStage({ paper, Reader, children }) {
  const { home, t } = useApp()
  const [displayed, show] = useState(false)
  const [slow, notice] = useState(false)
  const ready = useCallback(() => show(true), [])
  const waiting = !!paper && !displayed
  useLayoutEffect(() => {
    if (!paper) show(false)
    if (!waiting) {
      notice(false)
      return
    }
    function cancel(e) {
      if (e.key === 'Escape' && !e.isComposing && !document.querySelector('dialog[open]')) {
        e.preventDefault()
        e.stopPropagation()
        home()
      }
    }
    // Neither a slow volume nor an invalid page can strand a user on the
    // desk. The normal reader provides retry, password and file repair.
    const reminder = setTimeout(() => notice(true), 180)
    const fallback = setTimeout(ready, 1800)
    document.addEventListener('keydown', cancel, true)
    return () => {
      document.removeEventListener('keydown', cancel, true)
      clearTimeout(reminder)
      clearTimeout(fallback)
    }
  }, [waiting, paper?.session])
  return (
    <>
      {(!paper || waiting) && (
        <div style={{ display: 'contents' }} inert={waiting} aria-busy={waiting}>
          {children}
        </div>
      )}
      {paper && (
        <div className="reader-stage" inert={waiting} aria-hidden={waiting}>
          <Reader key={paper.session} paper={paper} reveal={waiting ? ready : undefined} />
        </div>
      )}
      {slow && waiting && (
        <div className="opening-paper row" role="status">
          <span>{t('正在打开论文…', 'Opening paper…')}</span>
          <Btn onClick={home}>{t('取消', 'Cancel')}</Btn>
        </div>
      )}
    </>
  )
}
