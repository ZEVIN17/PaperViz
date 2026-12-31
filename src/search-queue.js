// One active worker call and one replaceable draft. Owners still check
// whether a result belongs to the current view before publishing it.
export function createSearchQueue() {
  let timer, pending
  let busy = false
  let last = -Infinity
  function cancel() {
    clearTimeout(timer)
    pending = null
  }
  async function start() {
    if (busy || !pending) return
    busy = true
    const run = pending
    pending = null
    try {
      await run()
    } finally {
      busy = false
      if (pending) start()
    }
  }
  function schedule(query, run) {
    cancel()
    const now = performance.now()
    // Suppress broad single-letter scans during typing, and merge rapid
    // input events. Paste, ordinary terms and clearing don't need a fixed wait.
    const delay = query.length === 1 ? 80 : query && now - last < 32 ? 24 : 0
    last = now
    timer = setTimeout(() => {
      if (!query) return run() // Desk reset needs no search worker.
      pending = run
      start()
    }, delay)
  }
  return { cancel, schedule }
}
