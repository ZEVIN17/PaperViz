import React, { useContext, createContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
export const AppContext = createContext(null),
  useApp = () => useContext(AppContext),
  call = window.pv.call,
  uid = () => crypto.randomUUID()
export const escape = (s) =>
  String(s || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
export function Btn({ icon: Icon, label, children, active, className = '', ...props }) {
  return (
    <button
      className={className + (children ? '' : ' icon') + (active ? ' active' : '')}
      title={label}
      aria-label={label}
      aria-pressed={active}
      {...props}
    >
      {Icon && <Icon size={18} strokeWidth={1.75} />}
      {children}
    </button>
  )
}
export function Modal({ title, close, children, wide = false }) {
  const r = useRef(),
    { t } = useApp()
  useLayoutEffect(() => {
    const el = r.current
    const trigger = document.activeElement
    el.showModal()
    // React attempts autoFocus before a native dialog has been shown.
    el.querySelector('[data-initial-focus]')?.focus({ preventScroll: true })
    return () => {
      el.close()
      if (trigger?.isConnected && trigger !== document.body) trigger.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      className={wide ? 'wide' : ''}
      ref={r}
      onCancel={(e) => {
        // React also dispatches a nested dialog's cancel to its ancestors.
        // A single Escape must leave the parent and its focus intact.
        if (e.target !== e.currentTarget) return
        e.stopPropagation()
        close()
      }}
      onClick={(e) => {
        if (e.target === r.current) close()
      }}
      aria-label={title}
    >
      <section>
        <header>
          <h2>{title}</h2>
          <span className="grow" />
          <Btn icon={X} label={t('关闭', 'Close')} onClick={close} />
        </header>
        {children}
      </section>
    </dialog>
  )
}
export function Field({ title, value, onChange, autoFocus, ...props }) {
  return (
    <label className="field">
      {title}
      <input {...props} data-initial-focus={autoFocus || undefined} autoFocus={autoFocus} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
    </label>
  )
}
export function Picker({ options, value, onChange, label, disabled }) {
  return (
    <select
      disabled={disabled}
      aria-label={label}
      title={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {Object.entries(options).map(([k, v]) => (
        <option key={k} value={k}>
          {v}
        </option>
      ))}
    </select>
  )
}
export const paint = [
  '#863e3b',
  '#ba693e',
  '#344852',
  '#54727c',
  '#406354',
  '#797340',
  '#826380',
  '#66544d',
]
export function useSize(ref, includeHeight = false) {
  let [w, set] = useState(includeHeight ? [0, 0] : 0)
  useEffect(() => {
    let ro = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect
      if (width) set(includeHeight ? [width, height] : width)
    })
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return w
}
export function asURL(f) {
  return new Promise((res, rej) => {
    let r = new FileReader()
    r.onload = () => res(r.result)
    r.onerror = () => rej(r.error)
    r.readAsDataURL(f)
  })
}
