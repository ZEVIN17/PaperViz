import { useLayoutEffect, useRef, useState } from 'react'

const clamp = (n) => Math.max(0, Math.min(n, 1))
const box = (a, b) => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.abs(a.x - b.x),
  h: Math.abs(a.y - b.y),
})

// Coordinates are always relative to the displayed frame. A gesture updates
// only its transient overlay or scroll position until pointer-up commits it.
export function usePreviewGestures({ picking, frame, commit, cancel }) {
  const stage = useRef(),
    crop = useRef(),
    overlay = useRef()
  const drag = useRef(),
    center = useRef(),
    moved = useRef(false)
  const [scale, setScale] = useState(1)

  function zoom(value) {
    const el = crop.current,
      img = stage.current
    if (!img || !el) return
    const next = Math.min(4, Math.max(1, +value.toFixed(1)))
    if (next === scale) return
    const r = el.getBoundingClientRect(),
      s = img.getBoundingClientRect()
    center.current = {
      x: clamp((r.left + r.width / 2 - s.left) / s.width),
      y: clamp((r.top + r.height / 2 - s.top) / s.height),
    }
    setScale(next)
  }
  useLayoutEffect(() => {
    const c = center.current
    if (!c || !stage.current || !crop.current) return
    const el = crop.current,
      img = stage.current
    el.scrollTo(img.offsetWidth * c.x - el.clientWidth / 2, img.offsetHeight * c.y - el.clientHeight / 2)
    center.current = null
  }, [scale])

  function reset() {
    center.current = null
    setScale(1)
    crop.current?.scrollTo(0, 0)
    moved.current = false
    end()
  }
  function end() {
    const p = drag.current?.id
    drag.current = undefined
    if (overlay.current) overlay.current.style.transform = 'scale(0)'
    if (p !== undefined && stage.current?.hasPointerCapture(p)) stage.current.releasePointerCapture(p)
    stage.current?.classList.remove('panning')
  }
  function point(e) {
    const r = stage.current.getBoundingClientRect()
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) }
  }
  function onPointerDown(e) {
    if (!e.isPrimary || e.button !== 0) return
    moved.current = false
    if (picking) {
      e.preventDefault()
      drag.current = { id: e.pointerId, start: point(e), frame }
      stage.current.setPointerCapture(e.pointerId)
    } else if (scale > 1 && e.pointerType !== 'touch') {
      drag.current = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        left: crop.current.scrollLeft,
        top: crop.current.scrollTop,
      }
    }
  }
  function onPointerMove(e) {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    if (d.start) {
      if (!overlay.current) return
      const r = box(d.start, point(e))
      overlay.current.style.transform =
        'translate(' + r.x * 100 + '%, ' + r.y * 100 + '%) scale(' + r.w + ', ' + r.h + ')'
      return
    }
    if (!(e.buttons & 1)) return end()
    const dx = e.clientX - d.x,
      dy = e.clientY - d.y
    if (!moved.current) {
      if (Math.hypot(dx, dy) < 4) return
      stage.current.setPointerCapture(e.pointerId)
      stage.current.classList.add('panning')
      moved.current = true
    }
    crop.current.scrollTo(d.left - dx, d.top - dy)
  }
  function onPointerUp(e) {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    end()
    if (!d.start) return
    const r = box(d.start, point(e)),
      f = d.frame
    if (r.w < 0.015 || r.h < 0.015) return cancel()
    commit({ x: f.x + r.x * f.w, y: f.y + r.y * f.h, w: r.w * f.w, h: r.h * f.h })
  }
  function onPointerCancel(e) {
    if (drag.current?.id !== e.pointerId) return
    end()
    if (picking) cancel()
  }
  function onClickCapture(e) {
    if (!moved.current || !e.detail) return
    moved.current = false
    e.preventDefault()
    e.stopPropagation()
  }
  return {
    crop,
    stage,
    overlay,
    scale,
    zoom,
    end,
    reset,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerCancel,
      onPointerUp,
      onClickCapture,
      onLostPointerCapture: onPointerCancel,
    },
  }
}
