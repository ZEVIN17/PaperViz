// One disposable worker per batch. Speculation is limited to one small PDF.
// Only the foreground import loop can save an original or commit an index.
// Compile the local module while the worker loads its JavaScript dependencies.
// Each batch still gets fresh document memory.
async function loadModule(worker, signal) {
  try {
    const url = new URL('pdf_oxide_bg.wasm', location.href)
    const response = await fetch(url, { signal })
    const module =
      response.headers.get('Content-Type') === 'application/wasm'
        ? await WebAssembly.compileStreaming(response)
        : await WebAssembly.compile(await response.arrayBuffer())
    if (!signal.aborted) worker.postMessage(module)
  } catch {
    // A runtime that cannot clone a compiled module can load it in the worker.
    if (!signal.aborted) worker.postMessage(null)
  }
}
function makeWorker(signal) {
  const worker = new Worker(new URL('fast-worker.js', location.href), { type: 'module' })
  loadModule(worker, signal)
  return worker
}

export function batchParser(create = makeWorker) {
  let worker,
    startup,
    pending,
    next,
    closed = false
  function reset() {
    startup?.abort()
    startup = null
    worker?.terminate()
    worker = null
  }
  function close() {
    closed = true
    next = null
    pending?.(null)
    reset()
  }
  function parse(bytes) {
    return new Promise((resolve) => {
      if (closed || pending || bytes.byteLength > 32 * 1024 * 1024) return resolve(null)
      const done = (result) => {
        if (pending !== done) return
        pending = null
        clearTimeout(timer)
        if (!result) reset()
        resolve(result)
      }
      pending = done
      const timer = setTimeout(() => done(null), 15000)
      try {
        if (!worker) {
          startup = new AbortController()
          worker = create(startup.signal)
        }
        worker.onerror = (e) => {
          e.preventDefault()
          done(null)
        }
        worker.onmessageerror = () => done(null)
        worker.onmessage = (e) => done(e.data)
        worker.postMessage(bytes, [bytes.buffer])
      } catch {
        done(null)
      }
    })
  }

  function prefetch(file, prior, active) {
    if (!file || typeof file.arrayBuffer !== 'function' || !(file.size <= 2 * 1024 * 1024)) return
    const prepare = async () => {
      const bytes = new Uint8Array(await file.arrayBuffer())
      // Reuse the worker only after its prior message arrived. The next
      // original stays intact while the worker owns the transferred copy.
      await prior
      if (closed || !active()) return null
      return { bytes, quick: parse(bytes.slice()) }
    }
    // Report read errors at this file's position in the queue.
    next = prepare().catch((error) => ({ error }))
  }
  async function take() {
    const ready = next
    next = null
    const result = await ready
    if (result?.error) throw result.error
    return result
  }
  return { close, parse, prefetch, take }
}
