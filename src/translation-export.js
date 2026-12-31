// The native print promise is not interruptible. Check both sides of every
// call, including the last one, before reporting a result or asking to save.
export function checkExport(options) {
  if (options.active?.() === false) throw new DOMException('Export cancelled', 'AbortError')
}
export function exportCheckpoint(options) {
  let last = performance.now()
  return async () => {
    checkExport(options)
    if (options.active && performance.now() - last > 16) {
      if (globalThis.scheduler?.yield) await globalThis.scheduler.yield()
      else await new Promise((resume) => setTimeout(resume, 0))
      checkExport(options)
      last = performance.now()
    }
  }
}
