import React, { useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { MoreHorizontal } from 'lucide-react'
import { Btn, paint } from './ui'
import { metrics, place, windowFor, destination } from './book-layout'

function measure(el, view, list, count) {
  const css = getComputedStyle(el)
  const columns = list ? 1 : css.gridTemplateColumns.split(' ').length
  const layout = metrics({
    width: el.getBoundingClientRect().width,
    gap: parseFloat(css.rowGap),
    columns,
    count,
    list,
    em: parseFloat(css.fontSize),
  })
  const offset = el.getBoundingClientRect().top - view.getBoundingClientRect().top + view.scrollTop
  return { ...layout, offset, viewport: view.clientHeight }
}

// The library view, not each book, owns its scroll listener. A single
// focusable book may stay mounted outside the window for keyboard navigation.
export function Bookshelf({
  labels,
  pending,
  visible,
  byId,
  chosen,
  batch,
  select,
  edit,
  recap,
  scroll,
  resume,
  list,
  unread,
  manage,
  open,
}) {
  const root = useRef(),
    state = useRef(null),
    pinned = useRef()
  const [range, show] = useState(null)
  const count = visible.length
  const large = count > 120
  useLayoutEffect(() => {
    const el = root.current,
      view = scroll.current || el.closest('.desk')
    if (!large) {
      state.current = null
      show(null)
      return
    }
    let frame
    function refresh(force) {
      const last = state.current
      const layout = force || !last ? measure(el, view, list, count) : last.layout
      const next = windowFor(layout, view.scrollTop - layout.offset, layout.viewport, count)
      if (!force && next.start === last?.start && next.end === last?.end) return
      const entry = { ...next, layout, list, count }
      state.current = entry
      show(entry)
    }
    const onScroll = () => refresh(false)
    const resize = new ResizeObserver(() => {
      const { layout: old } = state.current
      const layout = measure(el, view, list, count)
      if (
        layout.span === old.span &&
        layout.across === old.across &&
        layout.height === old.height &&
        layout.viewport === old.viewport &&
        Math.abs(layout.offset - old.offset) < 0.5
      )
        return
      // Resizing around a deep scroll position must not throw the user
      // hundreds of books away when the number of columns changes.
      const center = Math.max(0, Math.floor((view.scrollTop - old.offset) / old.step))
      const anchor = center * old.across
      const inset = view.scrollTop - old.offset - center * old.step
      refresh(true)
      if (center > 0 && anchor < count && (old.across !== layout.across || old.step !== layout.step)) {
        cancelAnimationFrame(frame)
        frame = requestAnimationFrame(() => {
          view.scrollTop =
            layout.offset +
            Math.floor(anchor / layout.across) * layout.step +
            (inset * layout.step) / old.step
          refresh(false)
        })
      }
    })
    refresh(true)
    resize.observe(view)
    resize.observe(el.parentElement)
    resize.observe(el)
    view.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
      view.removeEventListener('scroll', onScroll)
    }
  }, [large, list, count, scroll, batch])
  const active = large && range?.list === list && range.count === count ? range : null
  const restore = useRef(resume)
  useLayoutEffect(() => {
    if (!restore.current || (large && !active)) return
    const prev = restore.current
    restore.current = null
    if (!prev.offset) return
    const view = scroll.current || root.current.closest('.desk')
    const layout = active?.layout
    const anchor = prev.shelfAnchor
    const oldIndex = layout && anchor?.id ? visible.findIndex((p) => p.id === anchor.id) : -1
    view.scrollTop =
      oldIndex >= 0 && Number.isFinite(anchor.fraction)
        ? layout.offset + (Math.floor(oldIndex / layout.across) + anchor.fraction) * layout.step
        : prev.offset
    // The first render contains only a few covers. Recompute the window
    // after the full scroll extent has been committed and before painting.
    if (active) {
      const next = windowFor(layout, view.scrollTop - layout.offset, layout.viewport, count)
      state.current = { ...active, ...next }
      show(state.current)
    }
  }, [active, large, scroll, visible, count])
  function position(book) {
    const view = scroll.current,
      offset = view.scrollTop
    let shelfAnchor = null
    if (active && offset > active.layout.offset) {
      const { step, across, offset: top } = active.layout
      const y = (offset - top) / step
      const first = Math.floor(y) * across
      // Opening a book brings it to the top. Anchor to a neighbor that
      // stays on this shelf, even if the reader changes window size.
      const i = visible[first]?.id === book.id ? first + 1 : first
      if (visible[i]) shelfAnchor = { id: visible[i].id, fraction: y - Math.floor(i / across) }
    }
    return { offset, shelfAnchor }
  }
  const start = active?.start ?? 0
  const end = active?.end ?? (large ? Math.min(16, count) : count)
  const items = Array.from({ length: end - start }, (_, i) => start + i)
  if (active && pinned.current && visible[pinned.current.index]?.id === pinned.current.id) {
    const i = pinned.current.index
    if (i < start) items.unshift(i)
    else if (i >= end) items.push(i)
  }
  function navigate(e) {
    if (e.altKey || e.metaKey || e.ctrlKey || e.isComposing || e.defaultPrevented) return
    const book = e.target.closest('.book')
    if (!book) return
    const index = Number(book.dataset.index),
      detail = e.target.closest('.icon')
    const view = scroll.current,
      el = root.current
    const layout = active?.layout || measure(el, view, list, count)
    let to,
      options = !!detail
    if (e.key === 'Tab') {
      if (!active || !!detail === e.shiftKey) return
      to = index + (e.shiftKey ? -1 : 1)
      if (to < 0 || to >= count || el.querySelector('[data-index="' + to + '"]')) return
      options = e.shiftKey
    } else {
      to = destination(index, count, layout, e.key, view.clientHeight)
      if (to == null) return
    }
    e.preventDefault()
    const selector = '[data-index="' + to + '"] ' + (options ? '.icon' : '.cover')
    if (active && !el.querySelector(selector)) {
      const top = Math.floor(to / layout.across) * layout.step
      view.scrollTop = layout.offset + top
      const next = windowFor(layout, view.scrollTop - layout.offset, view.clientHeight, count)
      state.current = { ...active, ...next }
      flushSync(() => show(state.current))
    }
    const target = el.querySelector(selector)
    target?.focus({ preventScroll: true })
    target?.closest('.book')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }

  return (
    <div
      ref={root}
      className={'books' + (list ? ' rows' : '') + (active ? ' windowed' : '')}
      role="list"
      aria-busy={pending}
      inert={pending}
      onKeyDown={navigate}
      style={active ? { height: active.layout.extent } : undefined}
    >
      {items.map((i) => {
        const a = visible[i],
          m = a.metadata,
          progress = Math.round(100 * (m.progress || 0))
        const selected = chosen.has(a.id)
        return (
          <div
            role="listitem"
            aria-setsize={count}
            aria-posinset={i + 1}
            data-index={i}
            className={'book ' + (selected ? 'selected' : '')}
            key={a.id}
            onFocus={() => {
              pinned.current = { index: i, id: a.id }
            }}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) pinned.current = null
            }}
            style={{
              '--cloth': byId.get(m.folder)?.color || paint[i % paint.length],
              ...(active && place(active.layout, i)),
            }}
          >
            <button
              className={m.guide ? 'cover handbook' : 'cover'}
              aria-pressed={batch ? selected : undefined}
              title={labels.heading(a)}
              onClick={() => (batch ? select(a.id) : open(a, position(a)))}
              onContextMenu={(e) => {
                if (batch || a.deleted || !m.page || !recap) return
                e.preventDefault()
                recap(a, position(a))
              }}
            >
              <small>{batch ? (selected ? '☑' : '☐') : String(i + 1).padStart(2, '0')}</small>
              <b>{a.title}</b>
              <small>{[labels.edition(a), a.author].filter(Boolean).join(' · ') || 'PDF'}</small>
              <span>{m.page ? 'p. ' + m.page + '  ·  ' + progress + '%' : unread}</span>
              {!!m.page && <i style={{ height: 24 + progress * 0.46 }} />}
            </button>
            <Btn icon={MoreHorizontal} label={manage} onClick={() => edit({ ...a }, position(a))} />
          </div>
        )
      })}
    </div>
  )
}
