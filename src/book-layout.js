// Shelf rows have a predictable stride. Use the browser's resolved grid column
// count to share breakpoints and gaps with the ordinary, non-windowed shelf.
export function metrics({ width, columns, gap, count, list, em }) {
  const across = list ? 1 : Math.max(1, columns)
  const span = (width - gap * (across - 1)) / across
  const height = list ? Math.max(45, Math.ceil(26 + em * 1.4)) : (span * 4) / 3
  const step = height + gap
  const rows = Math.ceil(count / across)
  return { across, span, height, gap, step, rows, extent: Math.max(0, (rows - 1) * step + height) }
}
export function windowFor({ across, rows, step }, offset, viewport, count) {
  // Keep at least a full view in both directions, including short windows.
  const visible = Math.max(1, Math.ceil(viewport / step))
  const pad = Math.max(2, visible)
  const first = Math.min(rows - 1, Math.max(0, Math.floor(offset / step)))
  return {
    first,
    start: Math.max(0, (first - pad) * across),
    end: Math.min(count, (first + visible + 1 + pad) * across),
  }
}
export function place(layout, index) {
  const { span, height, across, gap, step } = layout
  return {
    left: (index % across) * (span + gap),
    top: Math.floor(index / across) * step,
    width: span,
    height,
  }
}
export function destination(index, total, layout, key, viewport) {
  const block = layout.across * Math.max(1, Math.floor(viewport / layout.step) - 1)
  const delta = {
    ArrowDown: layout.across,
    ArrowUp: -layout.across,
    ArrowLeft: -1,
    ArrowRight: 1,
    PageUp: -block,
    PageDown: block,
    Home: -index,
    End: total - index - 1,
  }
  if (!Object.hasOwn(delta, key)) return
  return Math.min(total - 1, Math.max(0, index + delta[key]))
}
