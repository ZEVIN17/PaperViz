// Probe the v128 type in this runtime. Use the standard SIMD implementation,
// leaving Tesseract's scalar LSTM available for runtimes without SIMD.
export function recognizerCore(validate = WebAssembly.validate) {
  // (module (func (param v128) (result v128) local.get 0))
  // prettier-ignore
  const probe = Uint8Array.of(
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 6, 1, 96, 1, 123, 1, 123,
    3, 2, 1, 0, 10, 6, 1, 4, 0, 32, 0, 11,
  )
  return validate(probe) ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js'
}

async function createWorker(local, onError) {
  const { default: tesseract } = await import('tesseract.js')
  return tesseract.createWorker(['eng', 'chi_sim'], 1, {
    workerPath: local('ocr/worker.min.js'),
    workerBlobURL: false,
    corePath: local('ocr/' + recognizerCore()),
    langPath: local('ocr'),
    cacheMethod: 'none',
    errorHandler: onError,
  })
}

// Preserve the existing binary edge treatment only for high-contrast paper.
// Photographs and shaded pages go to the recognizer unchanged.
function preparePixels(canvas) {
  const ctx = canvas.getContext('2d')
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const rgba = pixels.data
  let bright = 0,
    ink = 0
  for (let i = 0; i < rgba.length; i += 64) {
    if (rgba[i + 1] > 238) bright++
    if (rgba[i + 1] < 110) ink++
  }
  if (bright > (rgba.length / 64) * 0.81 && ink > (rgba.length / 64) * 0.014) {
    for (let i = 0; i < rgba.length; i += 4)
      rgba[i] = rgba[i + 1] = rgba[i + 2] = rgba[i + 1] < 190 ? 0 : 255
    ctx.putImageData(pixels, 0, 0)
  }
}

export function createRecognizer({ local, renderImage, freeCanvas, load = createWorker }) {
  const active = new Set()
  let idle
  function discardIdle() {
    if (!idle) return
    clearTimeout(idle.timer)
    idle.worker.terminate()
    idle = null
  }

  function dispose() {
    discardIdle()
    for (const task of active) task.terminate()
  }

  async function recognize(pdf, num, ref) {
    let cancelled = false,
      reusable = false,
      cancel,
      canvas
    const interrupt = new Promise((_, reject) => {
      cancel = reject
    })
    const task = {
      terminate() {
        cancelled = true
        cancel(new DOMException('OCR cancelled / 已停止文字识别', 'AbortError'))
      },
    }
    ref.current = task
    active.add(task)
    const handle = idle || {}
    clearTimeout(handle.timer)
    idle = null
    handle.abort = cancel
    async function acquire() {
      if (handle.worker) return
      const worker = await load(local, (e) => handle.abort?.(new Error(String(e))))
      // Worker initialization and PDF rendering may finish after cancellation.
      if (cancelled) return worker.terminate()
      handle.worker = worker
      await worker.setParameters({ tessedit_pageseg_mode: '6' })
    }
    async function render() {
      const pg = await pdf.getPage(num)
      if (cancelled) return
      const { width, height } = pg.getViewport({ scale: 1 })
      const scale = Math.min(2.5, Math.sqrt(16000000 / (width * height)), 12000 / Math.max(width, height))
      const surface = await renderImage(pdf, num, scale)
      if (cancelled) return freeCanvas(surface)
      canvas = surface
      preparePixels(canvas)
    }
    async function run() {
      await Promise.all([acquire(), render()])
      if (cancelled) return
      const { data } = await handle.worker.recognize(canvas)
      if (cancelled) return
      return { text: data.text, confidence: data.confidence }
    }
    try {
      const result = await Promise.race([run(), interrupt])
      reusable = !cancelled
      return result
    } finally {
      cancelled = true
      active.delete(task)
      if (ref.current === task) ref.current = null
      handle.abort = null
      freeCanvas(canvas)
      if (reusable) {
        discardIdle()
        handle.timer = setTimeout(discardIdle, 20000)
        idle = handle
      } else await handle.worker?.terminate()
    }
  }
  return { recognize, dispose }
}
