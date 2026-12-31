import React, { useId, useLayoutEffect, useRef } from 'react'
import { Btn } from './ui'
import './reading-menu.css'

// Native light dismissal, top layer, focus restoration and select submenus.
// Measure only on open or resize. A menu never changes the reader's layout.
export function ReadingMenu({ label, trigger, icon, children, form = false, active, align = 'end' }) {
  const id = useId(),
    layer = useRef(),
    host = useRef()
  const triggerButton = () => host.current.firstElementChild
  const close = () => {
    layer.current?.hidePopover()
    triggerButton()?.focus({ preventScroll: true })
  }
  useLayoutEffect(() => {
    const menu = layer.current,
      button = triggerButton()
    function position() {
      const r = button.getBoundingClientRect(),
        edge = 9,
        top = r.bottom + 7,
        above = top + 195 > innerHeight && r.top > 235
      const width = Math.min(form ? 316 : 222, innerWidth - edge * 2)
      const start = align === 'end' ? r.right - width : r.left
      if (!r.width || r.bottom < 1 || r.top > innerHeight) {
        if (menu.matches(':popover-open')) menu.hidePopover()
        return
      }
      Object.assign(menu.style, {
        width: width + 'px',
        left: Math.max(edge, Math.min(innerWidth - width - edge, start)) + 'px',
        top: above ? 'auto' : top + 'px',
        bottom: above ? innerHeight - r.top + 7 + 'px' : 'auto',
        maxHeight: Math.max(1, above ? r.top - edge - 7 : innerHeight - top - edge) + 'px',
        transformOrigin: align === 'end' ? 'top right' : 'top left',
      })
    }
    const observer = new ResizeObserver(position)
    function toggle(e) {
      const open = e.newState === 'open'
      button.setAttribute('aria-expanded', String(open))
      if (open) {
        position()
        window.addEventListener('resize', position)
        observer.observe(button.closest('.bar,.lens-actions') || button)
      } else {
        observer.disconnect()
        window.removeEventListener('resize', position)
      }
    }
    menu.addEventListener('beforetoggle', toggle)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', position)
      menu.removeEventListener('beforetoggle', toggle)
    }
  }, [form, align])
  function key(e) {
    if (e.key === 'Escape' && layer.current.matches(':popover-open')) {
      e.stopPropagation()
      // Let the browser dismiss only the topmost element, including a nested select.
      return
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
    if (e.target.matches('select,textarea,input')) return
    const menu = layer.current
    if (!menu.matches(':popover-open')) {
      if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return
      menu.showPopover({ source: triggerButton() })
    }
    const items = [...menu.querySelectorAll('button:enabled,select:enabled,textarea:enabled')].filter(
      (x) => x.getClientRects().length,
    )
    if (!items.length) return
    e.preventDefault()
    e.stopPropagation()
    const i = items.indexOf(document.activeElement)
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? items.length - 1
          : e.key === 'ArrowDown'
            ? (i + 1) % items.length
            : i <= 0
              ? items.length - 1
              : i - 1
    items[next].focus()
  }
  return (
    <div
      className="pv-menu"
      ref={host}
      onKeyDown={key}
      onBlur={(e) => {
        if (
          e.relatedTarget &&
          !host.current.contains(e.relatedTarget) &&
          layer.current.matches(':popover-open')
        )
          layer.current.hidePopover()
      }}
    >
      <Btn
        label={label}
        icon={icon}
        active={active}
        popoverTarget={id}
        aria-controls={id}
        aria-expanded="false"
      >
        {trigger}
      </Btn>
      <div
        className={'pv-pop scroll' + (form ? ' pv-options' : '')}
        ref={layer}
        role="group"
        aria-label={label}
        id={id}
        popover="auto"
      >
        {children(close)}
      </div>
    </div>
  )
}
