import { useEffect, useRef } from 'react'
import { call } from './ui'

// A press held across a frame can overlap startup of an empty print view.
// Immediate clicks, AT and Enter retain the ordinary onClick path. Only
// that path is allowed to read content or initiate a print.
export function usePrintIntent(kind, enabled) {
  const press = useRef(null)
  function prepare() {
    if (press.current !== null) return
    press.current = requestAnimationFrame(() => {
      press.current = 'started'
      call('print.prepare', { kind }).catch(() => {})
    })
  }
  function release() {
    const job = press.current
    press.current = null
    if (typeof job === 'number') cancelAnimationFrame(job)
    return job === 'started'
  }
  function cancel() {
    if (release()) call('print.discard', { kind }).catch(() => {})
  }
  useEffect(() => {
    if (!enabled) return
    window.addEventListener('blur', cancel)
    return () => {
      window.removeEventListener('blur', cancel)
      cancel()
    }
  }, [kind, enabled])
  if (!enabled) return {}
  return {
    onPointerDown(e) {
      if (e.isPrimary && e.button === 0 && !e.ctrlKey) prepare()
    },
    onKeyDown(e) {
      if (!e.repeat && e.key === ' ') prepare()
      if (e.key === 'Escape') cancel()
    },
    onBlur: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    onClickCapture: release,
  }
}
