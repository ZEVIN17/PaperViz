// The page nav probe sits a little below the top of the viewport. Until it
// crosses the next page, every position in this interval can be on screen.
export function pageWindow(offsets, page, height, previous) {
  const count = offsets.length
  if (!count) return [0, 0]
  const index = Math.max(0, Math.min(page - 1, count - 1))
  const probe = Math.min(100, height * 0.15)
  const extra = Math.min(360, height * 0.45)
  // An explicit jump to the last page may be clamped by the scroll box.
  // The visible screen can then include several preceding sheets.
  const limit = offsets[count - 1].top + offsets[count - 1].h + 24 - height
  const top = Math.min(offsets[index].top - 18 - probe, limit) - extra
  const bottom = (offsets[index + 1]?.top ?? Infinity) + height - 18 - probe + extra
  let start = Math.max(0, index - 1),
    end = Math.min(count, index + 2)
  while (start > 0 && offsets[start - 1].top + offsets[start - 1].h > top) start--
  while (end < count && offsets[end].top < bottom) end++
  // At a boundary use the unused neighbour on the other side. Keep short
  // return jumps ready without rendering the gap between distant chapters.
  if (end - start < 3) {
    start = Math.max(0, end - 3)
    end = Math.min(count, start + 3)
  }
  if (Number.isInteger(previous) && previous > 0 && previous <= count && Math.abs(page - previous) === 2) {
    start = Math.min(start, previous - 1)
    end = Math.max(end, previous)
  }
  return [start, end]
}

// During a sustained fling, start the next full-resolution surfaces early.
// Keep the normal neighbour on the trailing edge for direction changes.
export function lookAhead(delta, elapsed) {
  if (elapsed <= 0 || elapsed >= 70) return 0
  const speed = Math.abs(delta) / Math.max(6, elapsed)
  return Math.sign(delta) * (speed > 48 ? 2 : speed > 21 ? 1 : 0)
}

export function extendWindow([start, end], direction, pages, offsets, width, density) {
  let remaining = 9_500_000
  for (let i = 0; i < Math.abs(direction); i++) {
    const index = direction > 0 ? end : start - 1
    // An estimated aspect ratio cannot establish a safe pixel budget.
    if (!pages[index]?.height || !pages[index]?.width) break
    const pixels = Math.ceil(width * density) * Math.ceil(offsets[index].h * density)
    if (pixels > remaining) break
    remaining -= pixels
    if (direction > 0) end++
    else start--
  }
  return [start, end]
}
