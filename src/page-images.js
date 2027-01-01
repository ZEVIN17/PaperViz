// PDF.js retains page-local image data until cleanup() or document close.
// Keep a short return path for scans, without flushing text-only operator lists.
// Views, OCR and figure previews may all be reading the same proxy.
const budgets = new WeakMap()
const limit = 32 * 1024 * 1024

export function holdPageImages(pdf, page) {
  let budget = budgets.get(pdf)
  if (!budget) budgets.set(pdf, (budget = { active: new WeakMap(), idle: new Map(), bytes: 0 }))
  const { active, idle } = budget
  active.set(page, (active.get(page) || 0) + 1)
  if (idle.has(page)) {
    budget.bytes -= idle.get(page)
    idle.delete(page)
  }
  let held = true
  return (interrupted = false) => {
    if (!held) return
    held = false
    const count = active.get(page) - 1
    if (count) {
      active.set(page, count)
      return
    }
    active.delete(page)
    if (pdf.loadingTask?.destroyed || page.destroyed) return
    // A cancelled render may still receive image data after release. Ask
    // PDF.js to stop accepting those objects even if none are available yet.
    if (interrupted) {
      page.cleanup()
      return
    }
    if (!page.objs?.[Symbol.iterator]) return

    // PDF.js 6 reports dataLen for decoded images. Never count commonObjs
    // (fonts and shared images), or directly close a bitmap used by PDF.js.
    let bytes = 0
    for (const [, obj] of page.objs) {
      if (Number.isSafeInteger(obj?.dataLen) && obj.dataLen > 0) bytes += obj.dataLen
    }
    if (!bytes) return
    if (bytes > limit) {
      page.cleanup()
      return
    }
    idle.set(page, bytes)
    budget.bytes += bytes
    for (const [old, cost] of idle) {
      if (budget.bytes <= limit) break
      idle.delete(old)
      budget.bytes -= cost
      // PDF.js defers cleanup if a render or operator list is in flight.
      if (!old.destroyed) old.cleanup()
    }
  }
}

// During a zoom gesture, keep one completed temporary vector document
// briefly. The owner creates a new session for each source page and mask.
// A pending or cancelled render is never handed to another consumer.
export function plateSession(clock = globalThis) {
  let idle,
    generation = 0
  function take() {
    const item = idle
    if (item) {
      clock.clearTimeout(item.timer)
      idle = undefined
    }
    return item
  }
  function clear() {
    generation++
    take()
      ?.doc.loadingTask.destroy()
      .catch(() => {})
  }
  async function release(item, complete, page) {
    const current = generation
    let reusable = false
    if (
      complete &&
      Number.isSafeInteger(item.bytes) &&
      item.bytes > 0 &&
      item.bytes <= 1024 * 1024 &&
      ++item.uses < 6
    ) {
      try {
        page ||= await item.doc.getPage(1)
        reusable = current === generation && cleanVectorPage(page)
      } catch {
        // Unknown PDF.js object types or an unavailable page cannot be retained.
      }
    }
    if (!reusable) {
      await item.doc.loadingTask.destroy()
      return
    }
    clear()
    idle = item
    item.timer = clock.setTimeout(clear, 430)
  }
  return { take, release, clear }
}

// Compressed size does not bound decoded bitmap memory. On an exclusive
// temporary page, allow only plain shared fonts and no page-local objects.
// Drop the display list too, since it can contain inline images and masks.
function cleanVectorPage(page) {
  if (page.destroyed || page.objs[Symbol.iterator]().next().done !== true) return false
  for (const [, font] of page.commonObjs)
    if (typeof font?.loadedName !== 'string' || font.isType3Font !== false || font.charProcOperatorList)
      return false
  return page.cleanup() === true
}
