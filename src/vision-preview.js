import { cropURL, frameFor } from './vision-index.js'

// The loader belongs to one open PDF. The reader may keep a short history
// for comparing figures. Never retain a pending render or a failed image.
export function createPreviewLoader({
  render,
  geometry,
  crop = cropURL,
  decode = decodeImage,
  backtrack = false,
}) {
  const history = new Map()
  const limit = 16 * 1024 * 1024
  let last
  function remember(page, value) {
    const { canvas, images, bytes } = value
    const cost = canvas.width * canvas.height * 4 + 2 * bytes
    if (!Number.isSafeInteger(cost) || cost <= 0 || cost > limit) return
    history.set(page, { cost, value: { ...value, images: new Map(images) } })
    let total = 0
    for (const entry of history.values()) total += entry.cost
    while (total > limit || history.size > 4) {
      const key = history.keys().next().value
      total -= history.get(key).cost
      history.delete(key)
    }
  }
  function clear() {
    last?.controller.abort()
    last = undefined
    history.clear()
  }
  function pageFor(page) {
    if (!last || last.page !== page) {
      last?.controller.abort()
      const cached = history.get(page)
      history.delete(page)
      if (backtrack && last?.ready) remember(last.page, last.ready)
      const controller = new AbortController()
      if (cached) {
        last = { page, controller, promise: Promise.resolve(cached.value), ready: cached.value }
        return last
      }
      const promise = Promise.all([render(page, controller.signal), geometry(page)]).then(
        ([canvas, lines]) => ({
          canvas,
          lines,
          images: new Map(),
          bytes: 0,
        }),
      )
      last = { page, promise, controller }
      promise.catch(() => {
        if (last?.promise === promise) clear()
      })
    }
    return last
  }

  async function load(source, current) {
    const request = pageFor(source.page)
    const page = await request.promise
    if (last !== request || !current()) return
    const { canvas, lines, images } = page
    const area = frameFor(source, lines)
    const key = JSON.stringify(area)
    let image = images.get(key)
    if (!image) {
      image = area ? crop(canvas, area) : canvas.toDataURL('image/png')
      await decode(image)
      if (last !== request || !current()) return
      // Bound cached PNG strings, including when many small labels share a page.
      if (image.length <= 6 * 1024 * 1024) {
        while (images.size && (images.size >= 6 || page.bytes + image.length > 6 * 1024 * 1024)) {
          const oldest = images.keys().next().value
          page.bytes -= images.get(oldest).length
          images.delete(oldest)
        }
        images.set(key, image)
        page.bytes += image.length
      }
    }
    if (backtrack) request.ready = page
    return { ...source, canvas, lines, area, image }
  }
  return { load, clear }
}

async function decodeImage(url) {
  const img = new Image()
  img.src = url
  await img.decode()
}
